using Veyra.Query.Topology.Catalog;

namespace Veyra.Query.Topology;

/// <summary>
/// Quiet blocks on the map (ADR 0074). A block the map saw before the window's end but not in the window stays, faded,
/// with no figures and no lines: for 7 days after it was last seen, and for as long as it keeps a place on a fixed map.
/// Every block answered says when it was first seen, so the map can say what is new.
/// </summary>
internal static class TopologyQuiet
{
    /// <summary>How long a quiet block stays on an open map after it was last seen.</summary>
    public static readonly TimeSpan Kept = TimeSpan.FromDays(7);

    /// <summary>
    /// Adds the quiet blocks to a map, and when each block was first seen. The caller leaves out what the person may
    /// not see and what someone hid.
    /// </summary>
    /// <param name="map">The map of the window.</param>
    /// <param name="seen">Every block the map remembers.</param>
    /// <param name="catalog">The catalog the person sees: its layout, systems, and places.</param>
    /// <param name="shows">Whether a block may be answered to the person: in their scope and not hidden.</param>
    /// <returns>The map with its quiet blocks.</returns>
    public static TopologyResponse Add(
        TopologyResponse map,
        IReadOnlyList<SeenBlock> seen,
        TopologyCatalog catalog,
        Func<string, bool> shows)
    {
        ArgumentNullException.ThrowIfNull(map);
        ArgumentNullException.ThrowIfNull(seen);
        ArgumentNullException.ThrowIfNull(catalog);
        ArgumentNullException.ThrowIfNull(shows);

        var byId = seen.ToDictionary(block => block.NodeId, StringComparer.Ordinal);
        var present = map.Nodes.Select(node => node.Id).ToHashSet(StringComparer.Ordinal);
        var placed = TopologyLayouts.IsFixed(catalog.Layout)
            ? (catalog.BlockPlaces ?? []).Select(place => place.Id).ToHashSet(StringComparer.Ordinal)
            : [];
        var settings = catalog.Nodes.ToDictionary(node => node.Id, StringComparer.Ordinal);
        var hosts = map.Groups.Where(group => group.Kind == "host").Select(group => group.Name)
            .ToHashSet(StringComparer.Ordinal);
        var nextRow = map.Nodes.Count == 0 ? 0 : map.Nodes.Max(node => node.Row) + 1;

        var quiet = seen
            .Where(block => !present.Contains(block.NodeId)
                && block.FirstSeen <= map.To
                && block.LastSeen < map.From
                && (map.To - block.LastSeen <= Kept || placed.Contains(block.NodeId))
                && shows(block.NodeId))
            .OrderBy(block => block.Name, StringComparer.OrdinalIgnoreCase)
            .Select((block, index) =>
            {
                settings.TryGetValue(block.NodeId, out var setting);

                return new TopologyNodeResponse(
                    block.NodeId,
                    block.Kind,
                    block.Name,
                    block.Environment,
                    block.Host is { } host && hosts.Contains(host) ? host : null,
                    block.Column,
                    nextRow + index,
                    block.Label,
                    "quiet",
                    0,
                    null,
                    null,
                    null,
                    block.Href,
                    setting?.System,
                    setting?.Criticality,
                    Size: setting?.Size,
                    FirstSeen: block.FirstSeen,
                    Quiet: true,
                    LastSeen: block.LastSeen);
            })
            .ToList();

        var nodes = map.Nodes
            .Select(node => byId.TryGetValue(node.Id, out var block) ? node with { FirstSeen = block.FirstSeen } : node)
            .Concat(quiet)
            .ToList();

        // The map answers places only for the blocks it drew; a quiet block keeps its own.
        var quietIds = quiet.Select(node => node.Id).ToHashSet(StringComparer.Ordinal);
        var places = (map.BlockPlaces ?? [])
            .Concat((catalog.BlockPlaces ?? []).Where(place => quietIds.Contains(place.Id)))
            .ToList();

        return map with { Nodes = nodes, BlockPlaces = places };
    }
}
