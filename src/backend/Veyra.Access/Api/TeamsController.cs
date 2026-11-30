using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Access.Sessions;
using Veyra.Access.Teams;
using Veyra.Access.Users;
using Veyra.Core.Security;

namespace Veyra.Access.Api;

/// <summary>
/// Teams and what each person may see and do (VEY-134, ADR 0047). People with the Users area read them; only Admins
/// change them, so nobody widens their own access.
/// </summary>
[ApiController]
[Route("api/v1/teams")]
[Authorize(Policy = AreaPolicies.UsersView)]
public sealed class TeamsController : ControllerBase
{
    private readonly TeamService _teams;

    private readonly UserStore _users;

    private readonly AccessCache _access;

    /// <summary>Creates the controller. The Access module builds it, so its services can stay internal.</summary>
    /// <param name="teams">The teams.</param>
    /// <param name="users">The people.</param>
    /// <param name="access">Each person's computed access.</param>
    internal TeamsController(TeamService teams, UserStore users, AccessCache access)
    {
        _teams = teams;
        _users = users;
        _access = access;
    }

    /// <summary>Every team with its members, Everyone first.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The teams.</returns>
    [HttpGet]
    [ProducesResponseType<IReadOnlyList<TeamResponse>>(StatusCodes.Status200OK)]
    public async Task<IActionResult> ListAsync(CancellationToken cancellationToken) =>
        Ok((await _teams.ListAsync(cancellationToken)).Select(TeamResponses.Team).ToList());

    /// <summary>Makes a team. Admins only.</summary>
    /// <param name="request">The team.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The team, or 400 with what is wrong.</returns>
    [HttpPost]
    [Authorize(Policy = VeyraPolicies.Admin)]
    [ProducesResponseType<TeamResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> CreateAsync(TeamRequest request, CancellationToken cancellationToken)
    {
        if (TeamResponses.Read(request, out var team) is { } problem)
        {
            return Problem(statusCode: StatusCodes.Status400BadRequest, title: problem);
        }

        try
        {
            var saved = await _teams.CreateAsync(team, Actor(), cancellationToken);

            return Created($"/api/v1/teams/{saved.Id}", TeamResponses.Team(new TeamWithMembers(saved, [])));
        }
        catch (TeamProblemException exception)
        {
            return Problem(statusCode: StatusCodes.Status400BadRequest, title: exception.Message);
        }
    }

    /// <summary>Changes what a team sees or may open; its members stay. Admins only.</summary>
    /// <param name="id">The team's ID.</param>
    /// <param name="request">The team as it should be.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The team, 404, or 400 with what is wrong.</returns>
    [HttpPut("{id:guid}")]
    [Authorize(Policy = VeyraPolicies.Admin)]
    [ProducesResponseType<TeamResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> UpdateAsync(Guid id, TeamRequest request, CancellationToken cancellationToken)
    {
        if (TeamResponses.Read(request, out var team) is { } problem)
        {
            return Problem(statusCode: StatusCodes.Status400BadRequest, title: problem);
        }

        try
        {
            if (await _teams.UpdateAsync(id, team, Actor(), cancellationToken) is null)
            {
                return NotFound();
            }

            var saved = (await _teams.ListAsync(cancellationToken)).Single(one => one.Team.Id == id);

            return Ok(TeamResponses.Team(saved));
        }
        catch (TeamProblemException exception)
        {
            return Problem(statusCode: StatusCodes.Status400BadRequest, title: exception.Message);
        }
    }

    /// <summary>Deletes a team; Everyone (today's access) cannot be. Admins only.</summary>
    /// <param name="id">The team's ID.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204, 404, or 400 for the built-in team.</returns>
    [HttpDelete("{id:guid}")]
    [Authorize(Policy = VeyraPolicies.Admin)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> DeleteAsync(Guid id, CancellationToken cancellationToken)
    {
        try
        {
            return await _teams.DeleteAsync(id, Actor(), cancellationToken) ? NoContent() : NotFound();
        }
        catch (TeamProblemException exception)
        {
            return Problem(statusCode: StatusCodes.Status400BadRequest, title: exception.Message);
        }
    }

    /// <summary>Puts a person in exactly these teams. Admins only.</summary>
    /// <param name="id">The person's ID.</param>
    /// <param name="request">The teams.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>Their access afterwards, 404, or 400 for a team that does not exist.</returns>
    [HttpPut("~/api/v1/users/{id:guid}/teams")]
    [Authorize(Policy = VeyraPolicies.Admin)]
    [ProducesResponseType<UserAccessResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> SetTeamsAsync(Guid id, UserTeamsRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        try
        {
            if (!await _teams.SetTeamsAsync(id, request.Teams, Actor(), cancellationToken))
            {
                return NotFound();
            }
        }
        catch (TeamProblemException exception)
        {
            return Problem(statusCode: StatusCodes.Status400BadRequest, title: exception.Message);
        }

        return await AccessAsync(id, cancellationToken);
    }

    /// <summary>A person's effective access, and which of their teams gives each part.</summary>
    /// <param name="id">The person's ID.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>Their access, or 404.</returns>
    [HttpGet("~/api/v1/users/{id:guid}/access")]
    [ProducesResponseType<UserAccessResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> AccessAsync(Guid id, CancellationToken cancellationToken)
    {
        if (await _users.FindByIdAsync(id, cancellationToken) is not { } user)
        {
            return NotFound();
        }

        var teams = await _teams.ForUserAsync(id, cancellationToken);

        return Ok(TeamResponses.UserAccess(await _access.ForAsync(user, cancellationToken), teams));
    }

    private string Actor() =>
        User.FindFirstValue(ClaimTypes.Email) ?? User.UserId().ToString();
}
