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
/// the hosts the metrics name, and the open alerts. With a focus, one block's two hops each way and its blast radius;
/// with a path, the way of an alert (ADR 0052). The map reads the same one model as the city, and serves the Simple
/// view trimmed; the catalog behind it stays Advanced.
/// </summary>
[ApiController]
[Route("api/v1/topology")]
[Authorize(Policy = AreaPolicies.TopologyView)]
public sealed class TopologyController : ControllerBase
{
    private readonly TopologyReader _reader;

    private readonly TopologyCatalogStore _catalog;

    private readonly CatalogSystemBlocks _systems;

    private readonly ICallerAccess _access;

    private readonly IAuditWriter _audit;

    private readonly TimeProvider _clock;

    private readonly ICallCounts _calls;

    private readonly TopologySeenStore _seen;

    /// <summary>Creates the controller. The Query module builds it, so its services can stay internal.</summary>
    /// <param name="reader">Reads the one model the map and the city share (ADR 0052).</param>
    /// <param name="catalog">What people set by hand.</param>
    /// <param name="systems">The blocks of each system, forgotten when the catalog is saved.</param>
    /// <param name="access">What the person may do: whether they may edit, and the environments they see.</param>
    /// <param name="audit">Where every save of the catalog is recorded (ADR 0041).</param>
    /// <param name="clock">The time of a save.</param>
    /// <param name="calls">The counted calls and sample calls a line of the map stands for (ADR 0069).</param>
    /// <param name="seen">The blocks the map has seen, for quiet blocks (ADR 0074).</param>
    internal TopologyController(
        TopologyReader reader,
        TopologyCatalogStore catalog,
        CatalogSystemBlocks systems,
        ICallerAccess access,
        IAuditWriter audit,
        TimeProvider clock,
        ICallCounts calls,
        TopologySeenStore seen)
    {
        _calls = calls;
        _seen = seen;
        _reader = reader;
        _catalog = catalog;
        _systems = systems;
        _access = access;
        _audit = audit;
        _clock = clock;
    }

    /// <summary>The map of a window, or one block's part of it.</summary>
    /// <param name="from">The start of the window; an hour before <paramref name="to"/> by default.</param>
    /// <param name="to">The end of the window; now by default.</param>
    /// <param name="environment">One environment, or every one.</param>
    /// <param name="focus">A node's ID, for its two hops each way and its blast radius.</param>
    /// <param name="path">A node's ID, for the way of its alert: from an entry block to it, and on (ADR 0052).</param>
    /// <param name="view">
    /// <c>simple</c> for the Simple view, trimmed on the server (ADR 0052); a person kept to Simple always gets it.
    /// </param>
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
        [FromQuery] string? path,
        [FromQuery] string? view,
        CancellationToken cancellationToken)
    {
        var simple = _reader.IsSimple(view);
        var model = await _reader.ReadAsync(from, to, environment, focus, path, simple, cancellationToken);

        if (model is null)
        {
            return Problem(title: TopologyReader.BadWindow, statusCode: 400);
        }

        // A focused read answers only part of the map: it neither records sightings nor shows quiet blocks.
        if (focus is not null)
        {
            return Ok(model.Map);
        }

        // Remember what the map drew, and keep what was seen before but is quiet now (ADR 0074). A sighting is at the
        // window's end, so looking at last week does not make a block seen now. Quiet blocks are history, which
        // Simple leaves out; a path read is the whole map with a way drawn on it, so it keeps them.
        var now = _clock.GetUtcNow();
        // The map places nothing by hand any more (ADR 0078), so no block is kept for a place of its own.
        var seen = await _seen.KeepAsync(
            model.Map.Nodes,
            model.Map.To < now ? model.Map.To : now,
            now,
            [],
            cancellationToken);
        var only = string.IsNullOrWhiteSpace(environment) ? null : environment.Trim();
        var saved = await _catalog.GetAsync(cancellationToken);
        var catalog = ObservedCatalog.Of(TopologyReader.Visible(saved, model.Scope));
        bool Shows(string id) =>
            !simple
            && !model.Hidden.Contains(id)
            && TopologyReader.Sees(model.Scope, id)
            && (only is null || id.Split(':', 3) is [_, var named, _] && (named.Length == 0 || named == only));

        return Ok(TopologyQuiet.Add(model.Map, seen.Blocks, catalog, Shows) with { SeenSince = seen.Since });
    }

    /// <summary>
    /// A line of the map opened (ADR 0069): its ends, its figures against a day earlier, its calls per step, and its
    /// failed and slowest calls, each of which opens its trace.
    /// </summary>
    /// <param name="edge">The line's ID, as the map answers it.</param>
    /// <param name="from">The start of the window; an hour before <paramref name="to"/> by default.</param>
    /// <param name="to">The end of the window; now by default.</param>
    /// <param name="environment">One environment, or every one.</param>
    /// <param name="view"><c>simple</c> for the Simple view, which leaves out the slowest calls.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The line; 400 without a line or for an invalid window; 404 when the map has no such line.</returns>
    [HttpGet("flow")]
    [ProducesResponseType<TopologyFlowResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> FlowAsync(
        [FromQuery] string? edge,
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        [FromQuery] string? environment,
        [FromQuery] string? view,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(edge))
        {
            return Problem(title: "Name the line to open: edge, as the map answers it.", statusCode: 400);
        }

        var simple = _reader.IsSimple(view);
        var flows = new Dictionary<string, IReadOnlyList<CallKey>>(StringComparer.Ordinal);
        var model = await _reader.ReadAsync(from, to, environment, null, null, simple, cancellationToken, flows);

        if (model is null)
        {
            return Problem(title: TopologyReader.BadWindow, statusCode: 400);
        }

        var map = model.Map;
        var line = map.Edges.FirstOrDefault(one => one.Id == edge);
        var start = map.Nodes.FirstOrDefault(node => node.Id == line?.From);
        var end = map.Nodes.FirstOrDefault(node => node.Id == line?.To);

        if (line is null || start is null || end is null)
        {
            return Problem(title: "The map of this window has no such line.", statusCode: 404);
        }

        var keys = flows.GetValueOrDefault(line.Id) ?? [];
        var window = map.To - map.From;
        var step = TopologyFlows.StepFor(window);
        var now = keys.Count == 0
            ? new CallFlow(0, 0, null, [])
            : await _calls.ReadFlowAsync(map.From, map.To, keys, step, cancellationToken);
        var before = keys.Count == 0
            ? now
            : await _calls.ReadFlowAsync(map.From.AddDays(-1), map.To.AddDays(-1), keys, window, cancellationToken);
        var failed = keys.Count == 0
            ? []
            : await _calls.ListSamplesAsync(map.From, map.To, keys, true, TopologyFlows.MaxFailed, cancellationToken);
        var slowest = simple || keys.Count == 0
            ? []
            : await _calls.ListSamplesAsync(map.From, map.To, keys, false, TopologyFlows.MaxSlowest, cancellationToken);
        var database = keys.Any(key => key.Kind == CallTargetKind.Database);

        return Ok(new TopologyFlowResponse(
            line.Id,
            start,
            end,
            line.Kind,
            line.Source,
            line.Health,
            line.Criticality,
            line.Note,
            now.Calls,
            now.Errors,
            now.P95Milliseconds,
            new TopologyFlowBeforeResponse(before.Calls, before.Errors, before.P95Milliseconds),
            (int)step.TotalSeconds,
            [
                .. now.Steps.Select(one => new TopologyFlowStepResponse(
                    one.Start,
                    one.Calls,
                    one.Errors,
                    one.P95Milliseconds)),
            ],
            TopologyFlows.Calls(failed, database, _access.Current),
            simple ? null : TopologyFlows.Calls(slowest, database, _access.Current)));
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
    [Authorize(Policy = AreaPolicies.AdvancedView)]
    [ProducesResponseType<TopologyCatalog>(StatusCodes.Status200OK)]
    public async Task<TopologyCatalog> GetCatalogAsync(
        [FromQuery] string? search,
        CancellationToken cancellationToken) =>
        TopologyCatalogSearch.Filter(
            TopologyReader.Visible(await _catalog.GetAsync(cancellationToken), _access.Current.Scope),
            search);

    /// <summary>
    /// Replaces the hand-made part of the topology at once, for everyone, from Settings → Topology
    /// or Hide on the dependency map. Admins only (ADR 0046). The catalog names the version it was made from; a save from an older version
    /// is refused, so neither place overwrites the other. Every save is recorded in the audit trail.
    /// </summary>
    /// <param name="catalog">The whole catalog, with the version it was made from.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The catalog as saved, 400 with what is wrong, or 409 when it moved on since.</returns>
    [HttpPut("catalog")]
    [Authorize(Policy = VeyraPolicies.Admin)]
    [Authorize(Policy = AreaPolicies.AdvancedView)]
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

}
