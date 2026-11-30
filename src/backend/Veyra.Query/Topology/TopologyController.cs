using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Core.Alerts;
using Veyra.Core.Security;
using Veyra.Core.Topology;
using Veyra.Query.Incidents;
using Veyra.Query.Topology.Catalog;

namespace Veyra.Query.Topology;

/// <summary>
/// The topology (VEY-125, ADR 0043): who depends on whom in a window, from the calls counted when spans are stored,
/// the hosts the metrics name, and the open alerts. With a focus, one block's two hops each way and its blast radius.
/// </summary>
[ApiController]
[Route("api/v1/topology")]
[Authorize(Policy = VeyraPolicies.Viewer)]
public sealed class TopologyController : ControllerBase
{
    /// <summary>The window when none is given.</summary>
    public static readonly TimeSpan DefaultWindow = TimeSpan.FromHours(1);

    /// <summary>The longest window: as long as the calls are kept.</summary>
    public static readonly TimeSpan MaxWindow = TimeSpan.FromDays(7);

    private readonly ICallCounts _calls;

    private readonly BlockRelations _blocks;

    private readonly IAlertStates _alerts;

    private readonly TopologyCatalogStore _catalog;

    private readonly IAgentReads _reads;

    private readonly TimeProvider _clock;

    /// <summary>Creates the controller. The Query module builds it, so its services can stay internal.</summary>
    /// <param name="calls">The calls counted per minute.</param>
    /// <param name="blocks">The blocks the metrics know, with their hosts.</param>
    /// <param name="alerts">The open alerts.</param>
    /// <param name="catalog">What people set by hand.</param>
    /// <param name="reads">Which agent reads which database server.</param>
    /// <param name="clock">The time now, for the default window.</param>
    internal TopologyController(
        ICallCounts calls,
        BlockRelations blocks,
        IAlertStates alerts,
        TopologyCatalogStore catalog,
        IAgentReads reads,
        TimeProvider clock)
    {
        _calls = calls;
        _blocks = blocks;
        _alerts = alerts;
        _catalog = catalog;
        _reads = reads;
        _clock = clock;
    }

    /// <summary>The map of a window, or one block's part of it.</summary>
    /// <param name="from">The start of the window; an hour before <paramref name="to"/> by default.</param>
    /// <param name="to">The end of the window; now by default.</param>
    /// <param name="environment">One environment, or every one.</param>
    /// <param name="focus">A node's ID, for its two hops each way and its blast radius.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The map, or 400 when the window is invalid.</returns>
    [HttpGet]
    [ProducesResponseType<TopologyResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> GetAsync(
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        [FromQuery] string? environment,
        [FromQuery] string? focus,
        CancellationToken cancellationToken)
    {
        var now = _clock.GetUtcNow();
        var end = to is { } asked && asked < now ? asked : now;
        var start = from ?? end - DefaultWindow;

        if (start >= end || end - start > MaxWindow)
        {
            return Problem(title: "The window is from before to, at most 7 days.", statusCode: 400);
        }

        var only = string.IsNullOrWhiteSpace(environment) ? null : environment.Trim();
        var calls = await _calls.ListAsync(start, end, only, cancellationToken);
        var blocks = (await _blocks.ListBlocksAsync(cancellationToken))
            .Where(block => only is null || block.Environment is null || block.Environment == only)
            .ToList();
        var alerts = (await _alerts.ListAsync(now, cancellationToken))
            .Where(alert => alert.ResolvedAt is null
                && (only is null || alert.Environment is null || alert.Environment == only))
            .ToList();

        var catalog = await _catalog.GetAsync(cancellationToken);
        var reads = (await _reads.ListAsync(cancellationToken))
            .Where(read => only is null || read.Environment is null || read.Environment == only)
            .ToList();

        return Ok(TopologyLayout.Build(
            calls,
            blocks,
            alerts,
            start,
            end,
            string.IsNullOrWhiteSpace(focus) ? null : focus,
            catalog,
            reads,
            MayEdit()));
    }

    /// <summary>
    /// The hand-made part of the topology as saved: systems, blocks' settings, and declared dependencies.
    /// </summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The catalog.</returns>
    [HttpGet("catalog")]
    [ProducesResponseType<TopologyCatalog>(StatusCodes.Status200OK)]
    public Task<TopologyCatalog> GetCatalogAsync(CancellationToken cancellationToken) =>
        _catalog.GetAsync(cancellationToken);

    /// <summary>
    /// Replaces the hand-made part of the topology with what edit mode saves, at once, for everyone. Editors and
    /// Admins.
    /// </summary>
    /// <param name="catalog">The whole catalog.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The catalog as saved, or 400 with what is wrong.</returns>
    [HttpPut("catalog")]
    [Authorize(Policy = VeyraPolicies.Editor)]
    [ProducesResponseType<TopologyCatalog>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> SaveCatalogAsync(TopologyCatalog catalog, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(catalog);

        if (TopologyCatalogRules.Problem(catalog) is { } problem)
        {
            return Problem(title: problem, statusCode: 400);
        }

        var by = User.FindFirstValue(ClaimTypes.Email) ?? User.FindFirstValue(ClaimTypes.NameIdentifier) ?? "?";
        await _catalog.ReplaceAsync(catalog, by, cancellationToken);

        return Ok(await _catalog.GetAsync(cancellationToken));
    }

    // Editors and Admins edit the topology; the role claim holds the role's number (ADR 0008).
    private bool MayEdit() =>
        int.TryParse(User.FindFirstValue(VeyraPolicies.RoleClaimType), out var role) && role >= 2;
}
