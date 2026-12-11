namespace Veyra.Query.Topology.Maps;

/// <summary>
/// Blocks and lines of the dependency map to add to a topology map (ADR 0078), as selected there, from the map's
/// version read.
/// </summary>
/// <param name="Version">The topology map's version the person read.</param>
/// <param name="Zone">The zone they go in, or null for none.</param>
/// <param name="Blocks">The blocks, each with its name and its place.</param>
/// <param name="Lines">The lines, by their ends on the dependency map.</param>
public sealed record TopologyMapAddition(
    long Version,
    string? Zone,
    IReadOnlyList<TopologyMapAddedBlock> Blocks,
    IReadOnlyList<TopologyMapAddedLine> Lines);
