using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Core.Security;
using Veyra.Query.Topology;

namespace Veyra.Query.City;

/// <summary>
/// The City look's city (VEY-152, ADR 0052): the topology's one model, read through the same reader as the map, and
/// where each part of it stands: districts, lots, streets, and the way of an alert. It serves the Simple view trimmed.
/// </summary>
[ApiController]
[Route("api/v1/city")]
[Authorize(Policy = AreaPolicies.TopologyView)]
public sealed class CityController : ControllerBase
{
    private readonly TopologyReader _reader;

    private readonly CityLotStore _lots;

    private readonly TimeProvider _clock;

    /// <summary>Creates the controller. The Query module builds it, so its services can stay internal.</summary>
    /// <param name="reader">Reads the one model the map and the city share.</param>
    /// <param name="lots">Keeps each block's lot.</param>
    /// <param name="clock">The time of a read, for the lots.</param>
    internal CityController(TopologyReader reader, CityLotStore lots, TimeProvider clock)
    {
        _reader = reader;
        _lots = lots;
        _clock = clock;
    }

    /// <summary>The city of a window.</summary>
    /// <param name="from">The start of the window; an hour before <paramref name="to"/> by default.</param>
    /// <param name="to">The end of the window; now by default.</param>
    /// <param name="environment">One environment, or every one.</param>
    /// <param name="group">The districts: <c>system</c> (the default), <c>host</c>, or <c>environment</c>.</param>
    /// <param name="focus">A node's ID, for its blast radius and suspects, lit in the city.</param>
    /// <param name="path">A node's ID, for the way of its alert from the users.</param>
    /// <param name="view"><c>simple</c> for the Simple view; a person kept to Simple always gets it.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The city, or 400 when the window or the grouping is invalid.</returns>
    [HttpGet]
    [ProducesResponseType<CityResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> GetAsync(
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        [FromQuery] string? environment,
        [FromQuery] string? group,
        [FromQuery] string? focus,
        [FromQuery] string? path,
        [FromQuery] string? view,
        CancellationToken cancellationToken)
    {
        var grouping = string.IsNullOrWhiteSpace(group) ? CityLayout.Groupings[0] : group.Trim().ToLowerInvariant();

        if (!CityLayout.Groupings.Contains(grouping))
        {
            return Problem(title: "The group is system, host, or environment.", statusCode: 400);
        }

        var simple = _reader.IsSimple(view);
        var model = await _reader.ReadAsync(from, to, environment, null, path, simple, cancellationToken);

        if (model is null)
        {
            return Problem(title: TopologyReader.BadWindow, statusCode: 400);
        }

        var map = model.Map;
        var lots = await _lots.KeepAsync(
            grouping,
            string.IsNullOrWhiteSpace(environment) ? "" : environment.Trim(),
            CityLayout.Placements(map, grouping),
            _clock.GetUtcNow(),
            model.CityPinned,
            cancellationToken);

        // A ghost is a block of the last 7 days the person sees, never one someone hid. Ghosts are history, which
        // Simple leaves out.
        var present = map.Nodes.Select(node => node.Id).ToHashSet(StringComparer.Ordinal);
        var drawn = lots
            .Where(lot => present.Contains(lot.NodeId)
                || (!simple && !model.Hidden.Contains(lot.NodeId) && Sees(model.Scope, lot)))
            .ToList();
        var city = CityLayout.Build(map, grouping, drawn, simple);

        if (!string.IsNullOrWhiteSpace(focus))
        {
            city = city with { Model = map with { Focus = model.Rebuild(focus).Focus } };
        }

        return Ok(city);
    }

    private static bool Sees(ReadScope scope, CityLot lot) =>
        scope.Sees(lot.Environment) && (scope.Blocks is null || scope.SeesBlock(lot.NodeId));
}
