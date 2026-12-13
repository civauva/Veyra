namespace Veyra.Query.Topology.Maps;

/// <summary>
/// A dependency seen that the topology map does not draw (ADR 0078): between two of its linked blocks, or from one to
/// a block not on it. It is suggested, never added by itself.
/// </summary>
/// <param name="Edge">The dependency map's line ID, which a dismissal keeps.</param>
/// <param name="From">The calling block's ID on the dependency map.</param>
/// <param name="To">The called block's ID on the dependency map.</param>
/// <param name="FromName">The calling block's name.</param>
/// <param name="ToName">The called block's name.</param>
/// <param name="FromBlock">The calling block on the topology map, or null when the caller is not on it (ADR 0080).</param>
/// <param name="ToBlock">The called block on the topology map, or null when it is not on it.</param>
/// <param name="Kind">The line's kind on the dependency map.</param>
/// <param name="CallsPerSecond">Its calls a second.</param>
public sealed record TopologyMapSuggestion(
    string Edge,
    string From,
    string To,
    string FromName,
    string ToName,
    string? FromBlock,
    string? ToBlock,
    string Kind,
    double? CallsPerSecond);
