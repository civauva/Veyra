namespace Veyra.Query.Topology.Maps;

/// <summary>
/// A topology map as its page reads it (ADR 0078): the map as kept, how each block and line stands over the range,
/// and the dependencies seen that it does not draw.
/// </summary>
/// <param name="Map">The map as kept; a linked block the person may not see is named "A block you cannot see".</param>
/// <param name="Blocks">How each block stands.</param>
/// <param name="Lines">What was seen on each line.</param>
/// <param name="Suggestions">
/// The dependencies seen that it does not draw, from or to a linked block, the busiest first, 50 at most.
/// </param>
/// <param name="From">The start of the range.</param>
/// <param name="To">The end of the range.</param>
/// <param name="Matches">Blocks drawn only that a block seen is named like, to link them (ADR 0080).</param>
public sealed record TopologyMapResponse(
    TopologyMapDocument Map,
    IReadOnlyList<TopologyMapBlockState> Blocks,
    IReadOnlyList<TopologyMapLineState> Lines,
    IReadOnlyList<TopologyMapSuggestion> Suggestions,
    DateTimeOffset From,
    DateTimeOffset To,
    IReadOnlyList<TopologyMapMatch> Matches);
