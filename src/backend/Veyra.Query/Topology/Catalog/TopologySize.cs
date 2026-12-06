namespace Veyra.Query.Topology.Catalog;

/// <summary>
/// The size someone gave a block's card on the map, in the map's own units (VEY-169), so a long name shows in full.
/// </summary>
/// <param name="Width">Across, from <see cref="TopologyCatalogRules.LeastWidth"/> to <see cref="TopologyCatalogRules.MostWidth"/>.</param>
/// <param name="Height">Down, from <see cref="TopologyCatalogRules.LeastHeight"/> to <see cref="TopologyCatalogRules.MostHeight"/>.</param>
public sealed record TopologySize(double Width, double Height);
