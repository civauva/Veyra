using System.Globalization;
using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Core.Alerts;
using Veyra.Core.Audit;
using Veyra.Core.Security;
using Veyra.Core.Topology;
using Veyra.Core.Uptime;
using Veyra.Query.Incidents;
using Veyra.Query.Topology.Catalog;

namespace Veyra.Query.Topology;

/// <summary>
/// The topology (VEY-125, ADR 0043): who depends on whom in a window, from the calls counted when spans are stored,
/// the hosts the metrics name, and the open alerts. With a focus, one block's two hops each way and its blast radius.
/// </summary>
[ApiController]
[Route("api/v1/topology")]
[Authorize(Policy = AreaPolicies.TopologyView)]
[Authorize(Policy = AreaPolicies.AdvancedView)]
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

    private readonly CatalogSystemBlocks _systems;

    private readonly IAgentReads _reads;

    private readonly ICallerAccess _access;

    private readonly IAuditWriter _audit;

    private readonly TimeProvider _clock;

    private readonly IUptimeHealth? _uptime;

    /// <summary>Creates the controller. The Query module builds it, so its services can stay internal.</summary>
    /// <param name="calls">The calls counted per minute.</param>
    /// <param name="blocks">The blocks the metrics know, with their hosts.</param>
    /// <param name="alerts">The open alerts.</param>
    /// <param name="catalog">What people set by hand.</param>
    /// <param name="systems">The blocks of each system, forgotten when the catalog is saved.</param>
    /// <param name="reads">Which agent reads which database server.</param>
    /// <param name="access">What the person may do: whether they may edit, and the environments they see.</param>
    /// <param name="audit">Where every save of the catalog is recorded (ADR 0041).</param>
    /// <param name="clock">The time now, for the default window.</param>
    /// <param name="uptime">
    /// The uptime checks, some of which are shown on the map (ADR 0049); none without the module.
    /// </param>
    internal TopologyController(
        ICallCounts calls,
        BlockRelations blocks,
        IAlertStates alerts,
        TopologyCatalogStore catalog,
        CatalogSystemBlocks systems,
        IAgentReads reads,
        ICallerAccess access,
        IAuditWriter audit,
        TimeProvider clock,
        IUptimeHealth? uptime = null)
    {
        _uptime = uptime;
        _access = access;
        _audit = audit;
        _calls = calls;
        _blocks = blocks;
        _alerts = alerts;
        _catalog = catalog;
        _systems = systems;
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

        // Only the person's environments: their calls, blocks, alerts, reads, and the hand-made parts that name them
        // (ADR 0047). A block without an environment belongs to every one, for those who see every one.
        var scope = _access.Current.Scope;
        var only = string.IsNullOrWhiteSpace(environment) ? null : environment.Trim();
        var calls = await _calls.ListAsync(start, end, scope.Narrow(only), cancellationToken);
        var blocks = (await _blocks.ListBlocksAsync(cancellationToken))
            .Where(block => only is null || block.Environment is null || block.Environment == only)
            .Where(block => scope.Sees(block.Environment))
            .ToList();
        var alerts = (await _alerts.ListAsync(now, cancellationToken))
            .Where(alert => alert.ResolvedAt is null
                && (only is null || alert.Environment is null || alert.Environment == only))
            .Where(alert => scope.Sees(alert.Environment))
            .ToList();

        var catalog = Visible(await _catalog.GetAsync(cancellationToken), scope);
        var reads = (await _reads.ListAsync(cancellationToken))
            .Where(read => only is null || read.Environment is null || read.Environment == only)
            .Where(read => scope.Sees(read.Environment))
            .ToList();

        var checks = _uptime is null
            ? []
            : (await _uptime.ListAsync(cancellationToken))
                .Where(check => check.OnMap && (only is null || check.Environment == only))
                .Where(check => scope.Sees(check.Environment))
                .ToList();

        var map = TopologyLayout.Build(
            calls,
            blocks,
            alerts,
            start,
            end,
            string.IsNullOrWhiteSpace(focus) ? null : focus,
            catalog,
            reads,
            MayEdit(),
            scope.Blocks is null ? null : scope.SeesBlock,
            checks);

        // A system none of whose blocks the person sees is left out, as it is for them empty.
        return Ok(scope.IsLimited
            ? map with { Groups = [.. map.Groups.Where(group => group.Kind != "system" || group.NodeIds.Count > 0)] }
            : map);
    }

    /// <summary>
    /// The hand-made part of the topology as saved: systems, blocks' settings, and declared dependencies, with the
    /// catalog's version and who saved it last.
    /// </summary>
    /// <param name="search">
    /// Only the rows that hold these words, for Settings → Topology (ADR 0046): systems by name, blocks by ID, and
    /// connections by their ends and note. Every row when omitted.
    /// </param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The catalog.</returns>
    [HttpGet("catalog")]
    [ProducesResponseType<TopologyCatalog>(StatusCodes.Status200OK)]
    public async Task<TopologyCatalog> GetCatalogAsync(
        [FromQuery] string? search,
        CancellationToken cancellationToken) =>
        TopologyCatalogSearch.Filter(Visible(await _catalog.GetAsync(cancellationToken), _access.Current.Scope), search);

    /// <summary>
    /// Replaces the hand-made part of the topology at once, for everyone, from the map's edit mode or Settings →
    /// Topology. Admins only (ADR 0046). The catalog names the version it was made from; a save from an older version
    /// is refused, so neither place overwrites the other. Every save is recorded in the audit trail.
    /// </summary>
    /// <param name="catalog">The whole catalog, with the version it was made from.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The catalog as saved, 400 with what is wrong, or 409 when it moved on since.</returns>
    [HttpPut("catalog")]
    [Authorize(Policy = VeyraPolicies.Admin)]
    [ProducesResponseType<TopologyCatalog>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> SaveCatalogAsync(TopologyCatalog catalog, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(catalog);

        if (TopologyCatalogRules.Problem(catalog) is { } problem)
        {
            return Problem(title: problem, statusCode: 400);
        }

        var by = User.FindFirstValue(ClaimTypes.Email) ?? User.FindFirstValue(ClaimTypes.NameIdentifier) ?? "?";
        var save = await _catalog.ReplaceAsync(catalog, by, cancellationToken);

        if (save.Current is { } current)
        {
            return Problem(
                title: $"The topology changed since you opened it: {current.SavedBy} saved it at "
                    + $"{current.SavedAt:yyyy-MM-dd HH:mm} UTC. Reload it, and make your change again.",
                statusCode: StatusCodes.Status409Conflict);
        }

        if (save.ReusedId is { } reused)
        {
            return Problem(
                title: $"The system ID '{reused}' belonged to a system removed before. Give the new system an ID of its "
                    + "own, so teams scoped to the old one do not see the new one.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        // Only a save that went through changes a system's blocks: a block moved into or out of a system joins or leaves
        // its teams' scope on their next request (ADR 0047).
        _systems.Forget();

        var saved = await _catalog.GetAsync(cancellationToken);
        await _audit.WriteAsync(
            [
                new AuditRecord(
                    _clock.GetUtcNow(),
                    VeyraAudit.Service,
                    null,
                    VeyraAudit.TopologySaved,
                    by,
                    "topology catalog",
                    "success",
                    TopologyCatalogChanges.Describe(save.Before!, saved),
                    null,
                    null,
                    new Dictionary<string, string> { ["veyra.topology.version"] = saved.Version.ToString(CultureInfo.InvariantCulture) },
                    new Dictionary<string, string>()),
            ],
            cancellationToken);

        return Ok(saved);
    }

    // The hand-made parts that name only blocks of the person's environments (ADR 0047). A block's ID names its
    // environment second, kind:environment:name.
    private static TopologyCatalog Visible(TopologyCatalog catalog, ReadScope scope)
    {
        if (!scope.IsLimited)
        {
            return catalog;
        }

        // Within them, only the blocks they see, and the systems that hold any of those (ADR 0047).
        bool Sees(string id) =>
            id.Split(':', 3) is [_, { Length: > 0 } named, _] && scope.Sees(named)
            && (scope.Blocks is null || scope.SeesBlock(id));

        var nodes = catalog.Nodes.Where(node => Sees(node.Id)).ToList();

        return catalog with
        {
            Systems = scope.Blocks is null
                ? catalog.Systems
                : [.. catalog.Systems.Where(system => nodes.Any(node => node.System == system.Id))],
            Nodes = nodes,
            Edges = [.. catalog.Edges.Where(edge => Sees(edge.From) && Sees(edge.To))],
        };
    }

    // Only Admins edit the topology catalog (ADR 0046).
    private bool MayEdit() => _access.Current.IsAdmin;
}
