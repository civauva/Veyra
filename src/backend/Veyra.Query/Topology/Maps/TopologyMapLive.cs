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

        // The system each block seen belongs to, by name, from the dependency map's system groups.
        var systems = seen.Groups
            .Where(group => group.Kind == "system")
            .SelectMany(group => group.NodeIds.Select(node => (node, group.Name)))
            .GroupBy(pair => pair.node, StringComparer.Ordinal)
            .ToDictionary(group => group.Key, group => group.First().Name, StringComparer.Ordinal);

        var states = map.Blocks.Select(block => State(block, hidden, nodes, systems, lastSeen, now)).ToList();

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
        // A dependency with at least one end on the map, not drawn, not dismissed, and not inside one block: from a block
        // to anything, or from a caller not on the map to a block (ADR 0080).
        var suggestions = edges.Values
            .Where(edge => (blockOf.ContainsKey(edge.From) || blockOf.ContainsKey(edge.To)) && !dismissed.Contains(edge.Id))
            .Where(edge => !(blockOf.GetValueOrDefault(edge.From) is { } from && blockOf.GetValueOrDefault(edge.To) is { } to && drawn.Contains((from, to))))
            .Where(edge => blockOf.GetValueOrDefault(edge.To) != blockOf.GetValueOrDefault(edge.From))
            .OrderByDescending(edge => edge.CallsPerSecond ?? 0)
            .ThenBy(edge => edge.Id, StringComparer.Ordinal)
            .Take(MaxSuggestions)
            .Select(edge => new TopologyMapSuggestion(
                edge.Id,
                edge.From,
                edge.To,
                nodes.GetValueOrDefault(edge.From)?.Name ?? TopologyMapSeed.NameIn(edge.From),
                nodes.GetValueOrDefault(edge.To)?.Name ?? TopologyMapSeed.NameIn(edge.To),
                blockOf.GetValueOrDefault(edge.From),
                blockOf.GetValueOrDefault(edge.To),
                edge.Kind,
                edge.CallsPerSecond))
            .ToList();

        var matches = Matches(map, nodes.Values, linkOf.Values.ToHashSet(StringComparer.Ordinal), sees);

        return new TopologyMapResponse(shown, states, lines, suggestions, seen.From, seen.To, matches);
    }

    // A drawn-only block whose name, without case, spaces, or punctuation, is the name of one block seen that the person
    // sees and that no block on the map stands for. A name shared by two blocks seen is not matched, as it is a guess.
    private static List<TopologyMapMatch> Matches(
        TopologyMapDocument map,
        IEnumerable<TopologyNodeResponse> nodes,
        HashSet<string> linked,
        Func<string, bool> sees)
    {
        var byName = nodes
            .Where(node => !linked.Contains(node.Id) && sees(node.Id))
            .GroupBy(node => Plain(node.Name), StringComparer.Ordinal)
            .Where(group => group.Key.Length > 0 && group.Count() == 1)
            .ToDictionary(group => group.Key, group => group.Single(), StringComparer.Ordinal);
        var taken = new HashSet<string>(StringComparer.Ordinal);
        var matches = new List<TopologyMapMatch>();

        foreach (var block in map.Blocks.Where(block => block.Link is null))
        {
            if (byName.GetValueOrDefault(Plain(block.Name)) is { } node && taken.Add(node.Id))
            {
                matches.Add(new TopologyMapMatch(block.Id, node.Id, node.Name));
            }
        }

        return matches;
    }

    // A name as compared: lower case, letters and digits only.
    private static string Plain(string name) =>
        string.Concat(name.Where(char.IsLetterOrDigit)).ToLowerInvariant();

    private static TopologyMapBlockState State(
        TopologyMapBlock block,
        HashSet<string> hidden,
        Dictionary<string, TopologyNodeResponse> nodes,
        Dictionary<string, string> systems,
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
                node.Href,
                System: systems.GetValueOrDefault(link),
                Host: node.Host,
                Environment: node.Environment);
        }

        var last = lastSeen.TryGetValue(link, out var at) ? at : (DateTimeOffset?)null;

        return new TopologyMapBlockState(
            block.Id,
            last is { } since && now - since >= QuietAfter ? "quiet" : "unseen",
            Href: nodes.GetValueOrDefault(link)?.Href,
            LastSeen: last);
    }
}
