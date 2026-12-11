using Veyra.Query.Topology.Catalog;

namespace Veyra.Query.Topology.Maps;

/// <summary>
/// The first topology map, made from the catalog people kept on the dependency map (ADR 0078), so nothing anyone
/// arranged is lost: each system becomes a zone where it was placed, each block in a system or placed in one becomes
/// a block linked to it, and each declared dependency between them a line.
/// </summary>
internal static class TopologyMapSeed
{
    /// <summary>What the first map is called.</summary>
    public const string Name = "Topology";

    // A zone nobody placed: its size and the room between zones, in map units.
    private const double _zoneWidth = 400;

    private const double _zoneGap = 40;

    // A block's footprint inside a zone, and the zone's border and heading.
    private const double _blockWidth = 170;

    private const double _blockHeight = 90;

    private const double _inset = 24;

    private const double _heading = 40;

    /// <summary>The first map from a catalog, or null when the catalog holds nothing a map would draw.</summary>
    /// <param name="catalog">The catalog as saved.</param>
    /// <param name="id">The new map's ID.</param>
    /// <param name="names">The names of the blocks the map has seen, by block ID; others take the name in their ID.</param>
    /// <returns>The map, or null.</returns>
    public static TopologyMapDocument? From(TopologyCatalog catalog, string id, IReadOnlyDictionary<string, string> names)
    {
        ArgumentNullException.ThrowIfNull(catalog);
        ArgumentNullException.ThrowIfNull(names);

        var groupPlaces = (catalog.GroupPlaces ?? [])
            .Where(place => place.Grouping == "system")
            .ToDictionary(place => place.Id, StringComparer.Ordinal);
        var blockPlaces = (catalog.BlockPlaces ?? [])
            .Where(place => place.Grouping == "system")
            .ToDictionary(place => place.Id, StringComparer.Ordinal);
        var settings = catalog.Nodes.ToDictionary(node => node.Id, StringComparer.Ordinal);

        // The blocks: those in a system, those placed in one, and the ends of declared dependencies.
        var ids = catalog.Nodes.Where(node => node.System is not null && !node.Hidden).Select(node => node.Id)
            .Concat(blockPlaces.Keys)
            .Concat(catalog.Edges.SelectMany(edge => new[] { edge.From, edge.To }))
            .Distinct(StringComparer.Ordinal)
            .Order(StringComparer.Ordinal)
            .ToList();

        if (ids.Count == 0 && catalog.Systems.Count == 0)
        {
            return null;
        }

        string? SystemOf(string block) =>
            blockPlaces.TryGetValue(block, out var place) ? place.Group : settings.GetValueOrDefault(block)?.System;

        // The zones: one per system, where it was placed, else in a row; then grown around their blocks.
        var zones = new List<TopologyZone>();
        var next = 0.0;

        foreach (var system in catalog.Systems)
        {
            var members = ids.Count(block => SystemOf(block) == system.Id);
            var rows = Math.Max(1, (int)Math.Ceiling(members / 2.0));
            var zone = groupPlaces.TryGetValue(system.Id, out var place)
                ? new TopologyZone(ZoneId(system.Id), system.Name, "system", null, place.X, place.Y, place.Width, place.Height)
                : new TopologyZone(
                    ZoneId(system.Id),
                    system.Name,
                    "system",
                    null,
                    next,
                    0,
                    _zoneWidth,
                    _heading + (rows * (_blockHeight + _inset)) + _inset);

            next = Math.Max(next, zone.X + zone.Width + _zoneGap);
            zones.Add(zone);
        }

        var zoneById = zones.ToDictionary(zone => zone.Id, StringComparer.Ordinal);
        var filled = new Dictionary<string, int>(StringComparer.Ordinal);
        var loose = 0;
        var bottom = zones.Count == 0 ? 0 : zones.Max(zone => zone.Y + zone.Height) + _zoneGap;
        var blocks = new List<TopologyMapBlock>();

        foreach (var (block, index) in ids.Select((block, index) => (block, index)))
        {
            var system = SystemOf(block);
            var zone = system is null ? null : zoneById.GetValueOrDefault(ZoneId(system));
            double x;
            double y;

            if (zone is not null && blockPlaces.TryGetValue(block, out var place) && place.Group == system)
            {
                (x, y) = (zone.X + place.X, zone.Y + place.Y);
            }
            else if (zone is not null)
            {
                var slot = filled.GetValueOrDefault(zone.Id);
                filled[zone.Id] = slot + 1;
                (x, y) = (zone.X + _inset + (slot % 2 * (_blockWidth + _inset)), zone.Y + _heading + (slot / 2 * (_blockHeight + _inset)));
            }
            else
            {
                (x, y) = (loose * (_blockWidth + _inset), bottom);
                loose++;
            }

            blocks.Add(new TopologyMapBlock(
                $"b{index + 1}",
                names.GetValueOrDefault(block) ?? NameIn(block),
                KindOf(block),
                block,
                zone?.Id,
                x,
                y,
                settings.GetValueOrDefault(block)?.Criticality));
        }

        // A zone grows to hold the blocks placed in it.
        zones = [.. zones.Select(zone => Around(zone, blocks.Where(block => block.Zone == zone.Id)))];

        var blockOf = blocks.ToDictionary(block => block.Link!, block => block.Id, StringComparer.Ordinal);
        var lines = catalog.Edges
            .Select((edge, index) => new TopologyMapLine(
                $"l{index + 1}",
                blockOf[edge.From],
                blockOf[edge.To],
                LineKind(edge.Kind),
                edge.Criticality,
                edge.Note))
            .Where(line => line.From != line.To)
            .ToList();

        return new TopologyMapDocument(id, Name, zones, blocks, lines);
    }

    /// <summary>A block's kind on a topology map from the dependency map's block ID.</summary>
    /// <param name="link">The dependency map's block ID, such as <c>service:production:orders-api</c>.</param>
    /// <returns>Its kind on a topology map.</returns>
    public static string KindOf(string link)
    {
        ArgumentNullException.ThrowIfNull(link);

        return link.Split(':', 2)[0] switch
        {
            "service" => "service",
            "database" => "database",
            "host" => "host",
            "check" => "check",
            "http" or "queue" or "outside" => "outside",
            _ => "other",
        };
    }

    /// <summary>The name in a dependency map's block ID: what follows its kind and environment.</summary>
    /// <param name="link">The block ID.</param>
    /// <returns>Its name.</returns>
    public static string NameIn(string link)
    {
        ArgumentNullException.ThrowIfNull(link);

        return link.Split(':', 3) is [_, _, var name] && name.Length > 0 ? name : link;
    }

    private static string ZoneId(string system) => $"z-{system}";

    // The catalog's dependency kinds in a topology map's words.
    private static string LineKind(string kind) => kind switch
    {
        "reads" => "reads",
        "writes" or "feeds" => "sends",
        "runs-on" => "depends",
        _ => "calls",
    };

    private static TopologyZone Around(TopologyZone zone, IEnumerable<TopologyMapBlock> blocks)
    {
        var right = zone.X + zone.Width;
        var lower = zone.Y + zone.Height;

        foreach (var block in blocks)
        {
            right = Math.Max(right, block.X + _blockWidth + _inset);
            lower = Math.Max(lower, block.Y + _blockHeight + _inset);
        }

        return zone with { Width = right - zone.X, Height = lower - zone.Y };
    }

    /// <summary>
    /// A first map cut to the rules (ADR 0078): a catalog may hold more than a map, so the first
    /// <see cref="TopologyMapRules.MaxZones"/> zones, <see cref="TopologyMapRules.MaxBlocks"/> blocks, and
    /// <see cref="TopologyMapRules.MaxLines"/> lines between them are kept, and the map can be saved again.
    /// </summary>
    /// <param name="map">The map made from the catalog.</param>
    /// <returns>The map within the rules.</returns>
    public static TopologyMapDocument Within(TopologyMapDocument map)
    {
        ArgumentNullException.ThrowIfNull(map);

        var zones = map.Zones.Take(TopologyMapRules.MaxZones).ToList();
        var zoneIds = zones.Select(zone => zone.Id).ToHashSet(StringComparer.Ordinal);
        var blocks = map.Blocks
            .Take(TopologyMapRules.MaxBlocks)
            .Select(block => block.Zone is { } zone && !zoneIds.Contains(zone) ? block with { Zone = null } : block)
            .ToList();
        var blockIds = blocks.Select(block => block.Id).ToHashSet(StringComparer.Ordinal);

        return map with
        {
            Zones = [.. zones.Select(zone => zone.Parent is { } parent && !zoneIds.Contains(parent) ? zone with { Parent = null } : zone)],
            Blocks = blocks,
            Lines = [.. map.Lines.Where(line => blockIds.Contains(line.From) && blockIds.Contains(line.To)).Take(TopologyMapRules.MaxLines)],
        };
    }
}
