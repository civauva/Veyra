namespace Veyra.Query.Topology.Maps;

/// <summary>
/// The blocks of a topology map a person may not see (ADR 0047, ADR 0078): drawn in their place without their name,
/// link, kind, criticality, or note, nor the notes of their lines; and kept as they are when that person saves the map,
/// so a save from a narrower team never strips what another team linked.
/// </summary>
internal static class TopologyMapHidden
{
    /// <summary>The map as a person may see it.</summary>
    /// <param name="map">The map as kept.</param>
    /// <param name="sees">Whether the person may see a dependency map block, by its ID.</param>
    /// <returns>The map with what they may not see withheld.</returns>
    public static TopologyMapDocument Hide(TopologyMapDocument map, Func<string, bool> sees)
    {
        ArgumentNullException.ThrowIfNull(map);
        ArgumentNullException.ThrowIfNull(sees);

        var hidden = HiddenIds(map, sees);

        if (hidden.Count == 0)
        {
            return map;
        }

        return map with
        {
            Blocks =
            [
                .. map.Blocks.Select(block => hidden.Contains(block.Id)
                    ? block with { Name = TopologyMapLive.Unseen, Link = null, Note = null, Kind = "other", Criticality = null }
                    : block),
            ],
            Lines =
            [
                .. map.Lines.Select(line => hidden.Contains(line.From) || hidden.Contains(line.To) ? line with { Note = null } : line),
            ],
        };
    }

    /// <summary>
    /// A map a person saves, with what they could not see put back from the map as kept: each hidden block's name,
    /// link, kind, criticality, and note (its place and zone are theirs to move), hidden blocks they left out, and the
    /// lines of hidden blocks with their notes.
    /// </summary>
    /// <param name="sent">The map as the person sent it.</param>
    /// <param name="kept">The map as kept, at the version they read.</param>
    /// <param name="sees">Whether the person may see a dependency map block, by its ID.</param>
    /// <returns>The map to save; <paramref name="sent"/> itself when nothing was hidden from them.</returns>
    public static TopologyMapDocument Keep(TopologyMapDocument sent, TopologyMapDocument kept, Func<string, bool> sees)
    {
        ArgumentNullException.ThrowIfNull(sent);
        ArgumentNullException.ThrowIfNull(kept);
        ArgumentNullException.ThrowIfNull(sees);

        var hidden = HiddenIds(kept, sees);

        if (hidden.Count == 0)
        {
            return sent;
        }

        var keptBlocks = kept.Blocks.Where(block => hidden.Contains(block.Id)).ToDictionary(block => block.Id, StringComparer.Ordinal);
        var blocks = sent.Blocks
            .Select(block => keptBlocks.GetValueOrDefault(block.Id) is { } was
                ? block with { Name = was.Name, Link = was.Link, Kind = was.Kind, Criticality = was.Criticality, Note = was.Note }
                : block)
            .ToList();
        blocks.AddRange(keptBlocks.Values.Where(was => blocks.All(block => block.Id != was.Id)));

        var onMap = blocks.Select(block => block.Id).ToHashSet(StringComparer.Ordinal);
        var keptLines = kept.Lines
            .Where(line => hidden.Contains(line.From) || hidden.Contains(line.To))
            .ToDictionary(line => line.Id, StringComparer.Ordinal);
        var lines = sent.Lines
            .Select(line => keptLines.GetValueOrDefault(line.Id) is { } was ? line with { Note = was.Note } : line)
            .ToList();
        lines.AddRange(keptLines.Values.Where(was =>
            lines.All(line => line.Id != was.Id) && onMap.Contains(was.From) && onMap.Contains(was.To)));

        return sent with { Blocks = blocks, Lines = lines };
    }

    private static HashSet<string> HiddenIds(TopologyMapDocument map, Func<string, bool> sees) =>
        map.Blocks
            .Where(block => block.Link is { } link && !sees(link))
            .Select(block => block.Id)
            .ToHashSet(StringComparer.Ordinal);
}
