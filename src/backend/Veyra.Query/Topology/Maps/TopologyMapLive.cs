namespace Veyra.Query.Topology.Maps;

/// <summary>
/// Joins a topology map to the dependency map of a range (ADR 0078): a linked block takes its block's health and
/// figures, a line between linked blocks the calls seen between them, and the dependencies seen that the map does not
/// draw become suggestions. The map itself is never changed.
/// </summary>
internal static class TopologyMapLive
{
    /// <summary>What a linked block the person may not see is called.</summary>
    public const string Unseen = "A block you cannot see";

    /// <summary>How long a linked block may send nothing before it is marked quiet.</summary>
    public static readonly TimeSpan QuietAfter = TimeSpan.FromDays(7);

    /// <summary>The most suggestions answered.</summary>
    public const int MaxSuggestions = 50;

    /// <summary>The map as its page reads it.</summary>
    /// <param name="map">The map as kept.</param>
    /// <param name="seen">The dependency map of the range.</param>
    /// <param name="sees">Whether the person may see a dependency map block, by its ID.</param>
    /// <param name="lastSeen">When linked blocks not in the range were last seen, by ID.</param>
    /// <param name="now">Now.</param>
    /// <returns>The map with how it stands.</returns>
    public static TopologyMapResponse Build(
        TopologyMapDocument map,
        TopologyResponse seen,
        Func<string, bool> sees,
        IReadOnlyDictionary<string, DateTimeOffset> lastSeen,
        DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(map);
        ArgumentNullException.ThrowIfNull(seen);
        ArgumentNullException.ThrowIfNull(sees);
        ArgumentNullException.ThrowIfNull(lastSeen);

        var nodes = seen.Nodes.ToDictionary(node => node.Id, StringComparer.Ordinal);
        var hidden = map.Blocks.Where(block => block.Link is { } link && !sees(link)).Select(block => block.Id).ToHashSet(StringComparer.Ordinal);

        // A block the person may not see keeps its place, without its name, link, or notes.
        var shown = TopologyMapHidden.Hide(map, sees);

        var states = map.Blocks.Select(block => State(block, hidden, nodes, lastSeen, now)).ToList();

        // The calls between two linked blocks, whichever line of the dependency map carries them.
        var edges = seen.Edges
            .Where(edge => edge.Source != "declared" && sees(edge.From) && sees(edge.To))
            .GroupBy(edge => (edge.From, edge.To))
            .ToDictionary(group => group.Key, group => group.OrderByDescending(edge => edge.CallsPerSecond ?? 0).First());
        var linkOf = map.Blocks.Where(block => block.Link is not null && !hidden.Contains(block.Id)).ToDictionary(block => block.Id, block => block.Link!, StringComparer.Ordinal);
        var lines = map.Lines.Select(line =>
            linkOf.GetValueOrDefault(line.From) is { } from
            && linkOf.GetValueOrDefault(line.To) is { } to
            && edges.GetValueOrDefault((from, to)) is { } edge
                ? new TopologyMapLineState(line.Id, true, edge.Id, edge.CallsPerSecond, edge.ErrorRatio, edge.P95Ms, edge.Health)
                : new TopologyMapLineState(line.Id, false))
            .ToList();

        var blockOf = linkOf.ToDictionary(pair => pair.Value, pair => pair.Key, StringComparer.Ordinal);
        var drawn = map.Lines.Select(line => (line.From, line.To)).ToHashSet();
        var dismissed = (map.Dismissed ?? []).ToHashSet(StringComparer.Ordinal);
        var suggestions = edges.Values
            .Where(edge => blockOf.ContainsKey(edge.From) && !dismissed.Contains(edge.Id))
            .Where(edge => !(blockOf.GetValueOrDefault(edge.To) is { } to && drawn.Contains((blockOf[edge.From], to))))
            .Where(edge => blockOf.GetValueOrDefault(edge.To) != blockOf[edge.From])
            .OrderByDescending(edge => edge.CallsPerSecond ?? 0)
            .ThenBy(edge => edge.Id, StringComparer.Ordinal)
            .Take(MaxSuggestions)
            .Select(edge => new TopologyMapSuggestion(
                edge.Id,
                edge.From,
                edge.To,
                nodes.GetValueOrDefault(edge.From)?.Name ?? TopologyMapSeed.NameIn(edge.From),
                nodes.GetValueOrDefault(edge.To)?.Name ?? TopologyMapSeed.NameIn(edge.To),
                blockOf[edge.From],
                blockOf.GetValueOrDefault(edge.To),
                edge.Kind,
                edge.CallsPerSecond))
            .ToList();

        return new TopologyMapResponse(shown, states, lines, suggestions, seen.From, seen.To);
    }

    private static TopologyMapBlockState State(
        TopologyMapBlock block,
        HashSet<string> hidden,
        Dictionary<string, TopologyNodeResponse> nodes,
        IReadOnlyDictionary<string, DateTimeOffset> lastSeen,
        DateTimeOffset now)
    {
        if (block.Link is not { } link)
        {
            return new TopologyMapBlockState(block.Id, "drawn");
        }

        if (hidden.Contains(block.Id))
        {
            return new TopologyMapBlockState(block.Id, "hidden");
        }

        if (nodes.GetValueOrDefault(link) is { } node && !node.Quiet)
        {
            return new TopologyMapBlockState(
                block.Id,
                node.State is "critical" or "warning" ? node.State : "ok",
                node.Alerts,
                node.CallsPerSecond,
                node.ErrorRatio,
                node.P95Ms,
                node.Label,
                node.Href);
        }

        var last = lastSeen.TryGetValue(link, out var at) ? at : (DateTimeOffset?)null;

        return new TopologyMapBlockState(
            block.Id,
            last is { } since && now - since >= QuietAfter ? "quiet" : "unseen",
            Href: nodes.GetValueOrDefault(link)?.Href,
            LastSeen: last);
    }
}
