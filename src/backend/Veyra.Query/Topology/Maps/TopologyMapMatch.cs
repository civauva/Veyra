namespace Veyra.Query.Topology.Maps;

/// <summary>
/// A block drawn only on a topology map, and a block of the dependency map the person sees that has the same name and is
/// not on the map yet, so it can be linked with a click (ADR 0080).
/// </summary>
/// <param name="Block">The block on the map.</param>
/// <param name="Link">The dependency map's block it could stand for.</param>
/// <param name="Name">That block's name.</param>
public sealed record TopologyMapMatch(string Block, string Link, string Name);
