namespace Veyra.Query.Topology.Maps;

/// <summary>A dependency map block to add to a topology map, linked to it.</summary>
/// <param name="Link">Its ID on the dependency map.</param>
/// <param name="Name">Its name.</param>
/// <param name="X">Its left edge on the topology map, from the dependency map's layout.</param>
/// <param name="Y">Its top edge on the topology map.</param>
public sealed record TopologyMapAddedBlock(string Link, string Name, double X, double Y);
