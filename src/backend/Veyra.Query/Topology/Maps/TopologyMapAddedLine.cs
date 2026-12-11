namespace Veyra.Query.Topology.Maps;

/// <summary>A dependency map line to add to a topology map, between blocks linked on it.</summary>
/// <param name="From">The calling block's ID on the dependency map.</param>
/// <param name="To">The called block's ID on the dependency map.</param>
/// <param name="Kind">Its kind on the dependency map, such as <c>calls</c> or <c>reads</c>.</param>
public sealed record TopologyMapAddedLine(string From, string To, string Kind);
