using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Access.Overview;
using Veyra.Access.Sessions;
using Veyra.Core.Overview;
using Veyra.Core.Security;

namespace Veyra.Access.Api;

/// <summary>
/// Overview layouts (ADR 0046): each signed-in person arranges their own Advanced Overview, and an Admin sets the
/// default for everyone without one. Layouts are kept on the server, so they follow a person to every device.
/// </summary>
[ApiController]
[Route("api/v1/overview/layout")]
[Authorize(Policy = VeyraPolicies.Viewer)]
[Authorize(Policy = AreaPolicies.OverviewView)]
[AccessErrors]
public sealed class OverviewLayoutController : ControllerBase
{
    private readonly OverviewLayoutService _layouts;

    internal OverviewLayoutController(OverviewLayoutService layouts)
    {
        _layouts = layouts;
    }

    /// <summary>The board the person's Advanced Overview shows, whose it is, and the tiles it may hold.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The board.</returns>
    /// <response code="200">The person's own board, else the default, else Veyra's.</response>
    [HttpGet]
    [ProducesResponseType<OverviewLayoutResponse>(StatusCodes.Status200OK)]
    public async Task<OverviewLayoutResponse> GetAsync(CancellationToken cancellationToken) =>
        ToResponse(await _layouts.GetAsync(User.UserId(), cancellationToken));

    /// <summary>Saves the person's own board.</summary>
    /// <param name="request">The tiles in board order.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The board as it now shows.</returns>
    /// <response code="200">The board is saved.</response>
    /// <response code="400">A tile is unknown, shown twice, or at a size it is not made for; or there are none or too many.</response>
    [HttpPut]
    [Consumes("application/json")]
    [ProducesResponseType<OverviewLayoutResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<OverviewLayoutResponse> PutAsync(
        OverviewLayoutRequest request,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        var userId = User.UserId();
        await _layouts.SaveAsync(userId, request.Tiles, cancellationToken);

        return ToResponse(await _layouts.GetAsync(userId, cancellationToken));
    }

    /// <summary>Drops the person's own board, so they see the default again.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>No content.</returns>
    /// <response code="204">The person sees the default board.</response>
    [HttpDelete]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<IActionResult> DeleteAsync(CancellationToken cancellationToken)
    {
        await _layouts.ResetAsync(User.UserId(), cancellationToken);

        return NoContent();
    }

    /// <summary>Sets the default board, for everyone without their own; kept in the settings history.</summary>
    /// <param name="request">The tiles in board order.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The Admin's board as it now shows.</returns>
    /// <response code="200">The default is saved.</response>
    /// <response code="400">A tile is unknown, shown twice, or at a size it is not made for; or there are none or too many.</response>
    /// <response code="403">The person is not an Admin.</response>
    [HttpPut("default")]
    [Authorize(Policy = VeyraPolicies.Admin)]
    [Consumes("application/json")]
    [ProducesResponseType<OverviewLayoutResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<OverviewLayoutResponse> PutDefaultAsync(
        OverviewLayoutRequest request,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        await _layouts.SaveDefaultAsync(User, request.Tiles, cancellationToken);

        return ToResponse(await _layouts.GetAsync(User.UserId(), cancellationToken));
    }

    /// <summary>Drops the default board, so everyone without their own sees Veyra's; kept in the settings history.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>No content.</returns>
    /// <response code="204">Everyone without their own board sees Veyra's.</response>
    /// <response code="403">The person is not an Admin.</response>
    [HttpDelete("default")]
    [Authorize(Policy = VeyraPolicies.Admin)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<IActionResult> DeleteDefaultAsync(CancellationToken cancellationToken)
    {
        await _layouts.ResetDefaultAsync(User, cancellationToken);

        return NoContent();
    }

    private OverviewLayoutResponse ToResponse(OverviewLayout layout) => new(
        layout.Tiles,
        layout.Source.ToString().ToLowerInvariant(),
        _layouts.Catalog(),
        OverviewTileCatalog.Most);
}
