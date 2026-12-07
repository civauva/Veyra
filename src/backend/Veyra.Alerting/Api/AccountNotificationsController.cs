using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Alerting.Notifications;
using Veyra.Alerting.Routing;
using Veyra.Core.Alerts;
using Veyra.Core.Security;

namespace Veyra.Alerting.Api;

/// <summary>
/// The signed-in person's own emails and the things they follow (ADR 0065). It shares <c>api/v1/account</c> with the
/// Access module's account, under its own paths: <c>notifications</c> and <c>follows</c>.
/// </summary>
[ApiController]
[Route("api/v1/account")]
[Authorize]
[AlertingErrors]
public sealed class AccountNotificationsController : ControllerBase
{
    /// <summary>The path segment that stands for no environment in a follow's address.</summary>
    public const string NoEnvironment = "-";

    private readonly PersonalChannels _personal;

    private readonly ICallerAccess _access;

    /// <summary>Creates the controller. The Alerting module builds it, so its service can stay internal.</summary>
    /// <param name="personal">The person's own emails and follows.</param>
    /// <param name="access">What the person sees, so nobody follows what they cannot see.</param>
    internal AccountNotificationsController(PersonalChannels personal, ICallerAccess access)
    {
        _personal = personal;
        _access = access;
    }

    /// <summary>The signed-in person's own emails, or the defaults before they first saved them.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>Their choices.</returns>
    /// <response code="200">Their choices.</response>
    [HttpGet("notifications")]
    [ProducesResponseType<AccountNotificationsResponse>(StatusCodes.Status200OK)]
    public async Task<IActionResult> GetNotificationsAsync(CancellationToken cancellationToken)
    {
        if (UserId() is not { } userId)
        {
            return Unauthorized();
        }

        var choices = await _personal.GetAsync(userId, cancellationToken);

        return Ok(new AccountNotificationsResponse(
            choices.Enabled,
            choices.About,
            choices.SendCritical,
            choices.SendWarning,
            choices.SendResolved,
            choices.Quiet is { } quiet
                ? new PersonalQuietHours(
                    ChannelChoices.Format(quiet.From),
                    ChannelChoices.Format(quiet.Until),
                    quiet.Weekends)
                : null));
    }

    /// <summary>
    /// Saves the signed-in person's own emails. The first save creates their channel: one message per incident,
    /// waiting 2 minutes for a Critical and 5 for a Warning, reminded every 4 hours.
    /// </summary>
    /// <param name="request">Their choices.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>No content.</returns>
    /// <response code="204">The choices are saved.</response>
    /// <response code="400">A choice breaks a rule; the title says which.</response>
    [HttpPut("notifications")]
    [Consumes("application/json")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> SaveNotificationsAsync(
        AccountNotificationsRequest request,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (UserId() is not { } userId)
        {
            return Unauthorized();
        }

        var quiet = request.QuietHours is { } entered
            ? ChannelChoices.Quiet(
                new QuietHoursInput(entered.From, entered.Until, null, entered.Weekends),
                shared: false)
            : null;

        await _personal.SaveAsync(
            userId,
            new PersonalChoices(
                request.Enabled,
                request.About,
                request.SendCritical,
                request.SendWarning,
                request.SendResolved,
                quiet),
            cancellationToken);

        return NoContent();
    }

    /// <summary>The things the signed-in person follows and can still see.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The things.</returns>
    /// <response code="200">The things.</response>
    [HttpGet("follows")]
    [ProducesResponseType<IReadOnlyList<FollowResponse>>(StatusCodes.Status200OK)]
    public async Task<IActionResult> ListFollowsAsync(CancellationToken cancellationToken)
    {
        if (UserId() is not { } userId)
        {
            return Unauthorized();
        }

        var followed = await _personal.ListFollowsAsync(userId, _access.Current.Scope, cancellationToken);

        return Ok(followed
            .Select(thing => new FollowResponse(
                AlertSubject.KindNameOf(thing.Block.Kind),
                thing.Block.Environment,
                thing.Block.Name,
                thing.Title))
            .ToList());
    }

    /// <summary>Follows a thing; following it again changes nothing.</summary>
    /// <param name="kind"><c>service</c>, <c>host</c>, <c>database</c>, <c>container</c>, or <c>check</c>.</param>
    /// <param name="environment">Its environment, or <c>-</c> for a thing whose telemetry names none.</param>
    /// <param name="name">
    /// Its name as its page names it: for a database server its engine and server, for a container <c>host/name</c>
    /// with the slash escaped, and for an uptime check its ID.
    /// </param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>No content.</returns>
    /// <response code="204">The thing is followed.</response>
    /// <response code="400">The kind is not one a person can follow.</response>
    /// <response code="404">The person cannot see the thing.</response>
    [HttpPut("follows/{kind}/{environment}/{name}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> FollowAsync(
        string kind,
        string environment,
        string name,
        CancellationToken cancellationToken)
    {
        if (UserId() is not { } userId)
        {
            return Unauthorized();
        }

        if (Block(kind, environment, name) is not { } block)
        {
            return NotAKind();
        }

        return await _personal.FollowAsync(userId, block, _access.Current.Scope, cancellationToken)
            ? NoContent()
            : NotFound();
    }

    /// <summary>Stops following a thing; a thing not followed stays so.</summary>
    /// <param name="kind"><c>service</c>, <c>host</c>, <c>database</c>, <c>container</c>, or <c>check</c>.</param>
    /// <param name="environment">Its environment, or <c>-</c> for a thing whose telemetry names none.</param>
    /// <param name="name">Its name, as it was followed.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>No content.</returns>
    /// <response code="204">The thing is not followed.</response>
    /// <response code="400">The kind is not one a person can follow.</response>
    /// <response code="404">The person neither follows nor can see the thing.</response>
    [HttpDelete("follows/{kind}/{environment}/{name}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> UnfollowAsync(
        string kind,
        string environment,
        string name,
        CancellationToken cancellationToken)
    {
        if (UserId() is not { } userId)
        {
            return Unauthorized();
        }

        if (Block(kind, environment, name) is not { } block)
        {
            return NotAKind();
        }

        return await _personal.UnfollowAsync(userId, block, _access.Current.Scope, cancellationToken)
            ? NoContent()
            : NotFound();
    }

    // The thing an address names. A route value keeps an escaped slash escaped, so a container's host/name is one
    // segment; "-" is no environment.
    private static FollowedBlock? Block(string kind, string environment, string name)
    {
        if (!AlertSubject.TryParseKind(kind, out var parsed) || name.Length == 0)
        {
            return null;
        }

        return new FollowedBlock(
            parsed,
            environment == NoEnvironment ? string.Empty : environment,
            name.Replace("%2F", "/", StringComparison.OrdinalIgnoreCase));
    }

    private Guid? UserId() =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;

    private ObjectResult NotAKind() =>
        Problem(
            title: "Follow a service, host, database, container, or check.",
            statusCode: StatusCodes.Status400BadRequest);
}
