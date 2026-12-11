namespace Veyra.Query.Topology.Maps;

/// <summary>What adding to a topology map came to.</summary>
/// <param name="Map">The map as saved.</param>
/// <param name="Blocks">How many blocks were added.</param>
/// <param name="Lines">How many lines were added.</param>
/// <param name="Already">How many of the blocks were on the map already, matched by their link.</param>
public sealed record TopologyMapAdded(TopologyMapDocument Map, int Blocks, int Lines, int Already);
