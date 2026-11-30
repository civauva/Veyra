namespace Veyra.Query.Topology.Catalog;

/// <summary>Where someone pinned a block, in the map's own units (ADR 0043).</summary>
/// <param name="X">Across.</param>
/// <param name="Y">Down.</param>
public sealed record TopologyPoint(double X, double Y);
