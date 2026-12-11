namespace Veyra.Query.Topology.Maps;

/// <summary>
/// Adds what was selected on the dependency map to a topology map (ADR 0078): each block linked to the one it came
/// from, unless one on the map already stands for it, and each line whose two ends are on the map and not yet joined.
/// </summary>
internal static class TopologyMapAdd
{
    /// <summary>The map with the blocks and lines added, and how many of each were.</summary>
    /// <param name="map">The map as saved.</param>
    /// <param name="addition">What to add.</param>
    /// <param name="sees">
    /// Whether the person may see a dependency map block: one they may not see is never added, nor counted as on the
    /// map, so adding cannot tell them what a map holds beyond their teams (ADR 0047).
    /// </param>
    /// <returns>The map, the blocks and lines added, and the blocks already on it.</returns>
    public static (TopologyMapDocument Map, int Blocks, int Lines, int Already) Apply(
        TopologyMapDocument map,
        TopologyMapAddition addition,
        Func<string, bool> sees)
    {
        ArgumentNullException.ThrowIfNull(sees);
        ArgumentNullException.ThrowIfNull(map);
        ArgumentNullException.ThrowIfNull(addition);

        var zone = addition.Zone is { } asked && map.Zones.Any(one => one.Id == asked) ? asked : null;
        var blocks = map.Blocks.ToList();
        var byLink = blocks.Where(block => block.Link is not null).ToDictionary(block => block.Link!, StringComparer.Ordinal);
        var already = 0;
        var next = NextNumber(blocks.Select(block => block.Id), 'b');

        foreach (var added in addition.Blocks.Where(added => sees(added.Link)).DistinctBy(added => added.Link, StringComparer.Ordinal))
        {
            if (byLink.ContainsKey(added.Link))
            {
                already++;

                continue;
            }

            var block = new TopologyMapBlock(
                $"b{next++}",
                string.IsNullOrWhiteSpace(added.Name) ? TopologyMapSeed.NameIn(added.Link) : added.Name.Trim(),
                TopologyMapSeed.KindOf(added.Link),
                added.Link,
                zone,
                added.X,
                added.Y);
            blocks.Add(block);
            byLink[added.Link] = block;
        }

        var lines = map.Lines.ToList();
        var joined = lines.Select(line => (line.From, line.To)).ToHashSet();
        var number = NextNumber(lines.Select(line => line.Id), 'l');
        var addedLines = 0;

        foreach (var added in addition.Lines.Where(added => sees(added.From) && sees(added.To)))
        {
            if (byLink.GetValueOrDefault(added.From) is not { } from
                || byLink.GetValueOrDefault(added.To) is not { } to
                || from.Id == to.Id
                || !joined.Add((from.Id, to.Id)))
            {
                continue;
            }

            lines.Add(new TopologyMapLine($"l{number++}", from.Id, to.Id, added.Kind == "reads" ? "reads" : "calls"));
            addedLines++;
        }

        return (map with { Blocks = blocks, Lines = lines }, blocks.Count - map.Blocks.Count, addedLines, already);
    }

    // The first number after every ID like "b12" on the map, so new IDs never meet old ones.
    private static int NextNumber(IEnumerable<string> ids, char prefix) =>
        ids.Select(id => id.Length > 1 && id[0] == prefix && int.TryParse(id.AsSpan(1), out var number) ? number : 0)
            .DefaultIfEmpty(0)
            .Max() + 1;
}
