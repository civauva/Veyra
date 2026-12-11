using System.Globalization;
using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Core.Audit;
using Veyra.Core.Security;

namespace Veyra.Query.Topology.Maps;

/// <summary>
/// Topology maps (ADR 0078): designed maps people keep, apart from the observed dependency map, linked to its blocks
/// so they show live health. Reading needs the Topology maps area's View; changing them its Edit.
/// </summary>
[ApiController]
[Route("api/v1/topology/maps")]
[Authorize(Policy = AreaPolicies.TopologyMapsView)]
public sealed class TopologyMapsController : ControllerBase
{
    private readonly TopologyMapStore _maps;

    private readonly TopologyReader _reader;

    private readonly ICallerAccess _access;

    private readonly IAuditWriter _audit;

    private readonly TimeProvider _clock;

    /// <summary>Creates the controller.</summary>
    /// <param name="maps">The maps as kept.</param>
    /// <param name="reader">The dependency map's reader, for how linked blocks stand.</param>
    /// <param name="access">The person's scope: what they may not see is withheld from answers and kept as it was on saves.</param>
    /// <param name="audit">The audit trail every change is written to (ADR 0041).</param>
    /// <param name="clock">The clock.</param>
    internal TopologyMapsController(
        TopologyMapStore maps,
        TopologyReader reader,
        ICallerAccess access,
        IAuditWriter audit,
        TimeProvider clock)
    {
        _maps = maps;
        _reader = reader;
        _access = access;
        _audit = audit;
        _clock = clock;
    }

    /// <summary>The topology maps, by name; the first read makes the catalog into the first map.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The maps.</returns>
    [HttpGet]
    public async Task<IReadOnlyList<TopologyMapSummary>> ListAsync(CancellationToken cancellationToken) =>
        await _maps.ListAsync(cancellationToken);

    /// <summary>Makes an empty topology map.</summary>
    /// <param name="name">Its name.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>201 with the map; 400 without a name; 409 when another map has it.</returns>
    [HttpPost]
    [Authorize(Policy = AreaPolicies.TopologyMapsEdit)]
    [ProducesResponseType<TopologyMapDocument>(StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> CreateAsync(TopologyMapName name, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(name);

        if (string.IsNullOrWhiteSpace(name.Name) || name.Name.Trim().Length > TopologyMapRules.MaxName)
        {
            return Problem(title: $"A map needs a name of at most {TopologyMapRules.MaxName} characters.", statusCode: 400);
        }

        var by = Who();

        if (await _maps.CreateAsync(name.Name, by, cancellationToken) is not { } map)
        {
            return Problem(title: $"A map is already called '{name.Name.Trim()}'. Give this one a name of its own.", statusCode: 409);
        }

        await AuditAsync(VeyraAudit.TopologyMapSaved, by, map, $"made the topology map '{map.Name}'", cancellationToken);

        return Created($"/api/v1/topology/maps/{map.Id}", map);
    }

    /// <summary>
    /// A topology map with how it stands over a range: each linked block's health and figures, the calls seen on
    /// each line, and the dependencies seen that it does not draw.
    /// </summary>
    /// <param name="id">The map's ID.</param>
    /// <param name="from">The start of the range; an hour before <paramref name="to"/> by default.</param>
    /// <param name="to">The end of the range; now by default.</param>
    /// <param name="environment">One environment's figures, or every one's.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The map; 400 for an invalid range; 404 when there is no such map.</returns>
    [HttpGet("{id}")]
    [ProducesResponseType<TopologyMapResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetAsync(
        string id,
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        [FromQuery] string? environment,
        CancellationToken cancellationToken)
    {
        if (await _maps.GetAsync(id, cancellationToken) is not { } map)
        {
            return Problem(title: "There is no such topology map.", statusCode: 404);
        }

        var model = await _reader.ReadAsync(from, to, environment, null, null, false, cancellationToken);

        if (model is null)
        {
            return Problem(title: TopologyReader.BadWindow, statusCode: 400);
        }

        var shown = model.Map.Nodes.Select(node => node.Id).ToHashSet(StringComparer.Ordinal);
        var away = map.Blocks
            .Where(block => block.Link is { } link && !shown.Contains(link))
            .Select(block => block.Link!)
            .ToList();
        var lastSeen = await _maps.LastSeenAsync(away, cancellationToken);

        return Ok(TopologyMapLive.Build(
            map,
            model.Map,
            link => TopologyReader.Sees(model.Scope, link),
            lastSeen,
            _clock.GetUtcNow()));
    }

    /// <summary>Saves a topology map whole, from the version read.</summary>
    /// <param name="id">The map's ID.</param>
    /// <param name="map">The map, with the version it was read at.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The map as saved; 400 when it is not whole or the name is taken; 404 when there is none; 409 when it changed since.</returns>
    [HttpPut("{id}")]
    [Authorize(Policy = AreaPolicies.TopologyMapsEdit)]
    [ProducesResponseType<TopologyMapDocument>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> SaveAsync(string id, TopologyMapDocument map, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(map);

        return await KeepAsync(map with { Id = id }, null, cancellationToken);
    }

    /// <summary>
    /// Adds blocks and lines selected on the dependency map to a topology map, linked to them; a block already on it
    /// is matched by its link and not added twice.
    /// </summary>
    /// <param name="id">The map's ID.</param>
    /// <param name="addition">What to add, from the map's version read.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>What was added; 404 when there is no such map; 409 when it changed since it was read.</returns>
    [HttpPost("{id}/add")]
    [Authorize(Policy = AreaPolicies.TopologyMapsEdit)]
    [ProducesResponseType<TopologyMapAdded>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> AddAsync(string id, TopologyMapAddition addition, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(addition);

        if (await _maps.GetAsync(id, cancellationToken) is not { } current)
        {
            return Problem(title: "There is no such topology map.", statusCode: 404);
        }

        var added = TopologyMapAdd.Apply(current with { Version = addition.Version }, addition, Sees);

        return await KeepAsync(added.Map, added, cancellationToken);
    }

    /// <summary>Deletes a topology map.</summary>
    /// <param name="id">The map's ID.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>204; 404 when there is none.</returns>
    [HttpDelete("{id}")]
    [Authorize(Policy = AreaPolicies.TopologyMapsEdit)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> DeleteAsync(string id, CancellationToken cancellationToken)
    {
        if (await _maps.DeleteAsync(id, cancellationToken) is not { } map)
        {
            return Problem(title: "There is no such topology map.", statusCode: 404);
        }

        await AuditAsync(VeyraAudit.TopologyMapDeleted, Who(), map, $"deleted the topology map '{map.Name}'", cancellationToken);

        return NoContent();
    }

    private async Task<IActionResult> KeepAsync(
        TopologyMapDocument map,
        (TopologyMapDocument Map, int Blocks, int Lines, int Already)? added,
        CancellationToken cancellationToken)
    {
        if (TopologyMapRules.Problem(map) is { } problem)
        {
            return Problem(title: problem, statusCode: 400);
        }

        var by = Who();
        var save = await _maps.SaveAsync(map, by, Sees, cancellationToken);

        if (save.Missing)
        {
            return Problem(title: "There is no such topology map.", statusCode: 404);
        }

        if (save.Current is { } current)
        {
            return Problem(
                title: $"The map changed since you opened it: {current.SavedBy} saved it at "
                    + $"{current.SavedAt:yyyy-MM-dd HH:mm} UTC. Reload it, and make your change again.",
                statusCode: StatusCodes.Status409Conflict);
        }

        if (save.NameTaken)
        {
            // 400, not 409: the map did not change under them, so reloading it would not help.
            return Problem(title: $"A map is already called '{map.Name.Trim()}'. Give this one a name of its own.", statusCode: 400);
        }

        var saved = save.Saved!;
        var said = added is { } one
            ? $"added {one.Blocks} blocks and {one.Lines} lines to the topology map '{saved.Name}'"
            : $"saved the topology map '{saved.Name}': {saved.Zones.Count} zones, {saved.Blocks.Count} blocks, {saved.Lines.Count} lines";
        await AuditAsync(VeyraAudit.TopologyMapSaved, by, saved, said, cancellationToken);

        // The answer withholds what the saver may not see, as the read does.
        var shown = TopologyMapHidden.Hide(saved, Sees);

        return added is { } done ? Ok(new TopologyMapAdded(shown, done.Blocks, done.Lines, done.Already)) : Ok(shown);
    }

    // Whether the person may see a dependency map block, by its ID (ADR 0047).
    private bool Sees(string link) => TopologyReader.Sees(_access.Current.Scope, link);

    private string Who() =>
        User.FindFirstValue(ClaimTypes.Email) ?? User.FindFirstValue(ClaimTypes.NameIdentifier) ?? "?";

    private async Task AuditAsync(string action, string by, TopologyMapDocument map, string said, CancellationToken cancellationToken) =>
        await _audit.WriteAsync(
            [
                new AuditRecord(
                    _clock.GetUtcNow(),
                    VeyraAudit.Service,
                    null,
                    action,
                    by,
                    $"topology map {map.Id}",
                    "success",
                    said,
                    null,
                    null,
                    new Dictionary<string, string>
                    {
                        ["veyra.topology.map"] = map.Id,
                        ["veyra.topology.version"] = map.Version.ToString(CultureInfo.InvariantCulture),
                    },
                    new Dictionary<string, string>()),
            ],
            cancellationToken);
}
