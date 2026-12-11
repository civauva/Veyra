using Veyra.Query.Topology.Catalog;

namespace Veyra.Query.Topology;

/// <summary>
/// The part of the catalog the dependency map still uses (ADR 0078). The map is observed only: it groups blocks by
/// the systems set on Settings, leaves out the blocks hidden there, and joins a block to the one it is the same as
/// (ADR 0055). What was drawn by hand, the declared dependencies and the blocks only they name, criticality, places,
/// sizes, and the layout mode, now lives on the topology maps, which grow from this one.
/// </summary>
internal static class ObservedCatalog
{
    /// <summary>The catalog as the dependency map reads it.</summary>
    /// <param name="catalog">The catalog as saved.</param>
    /// <returns>Its systems, hidden blocks, and same blocks, without anything drawn by hand.</returns>
    public static TopologyCatalog Of(TopologyCatalog catalog)
    {
        ArgumentNullException.ThrowIfNull(catalog);

        return catalog with
        {
            Systems = [.. catalog.Systems.Select(system => system with { Criticality = null })],
            Nodes = [.. catalog.Nodes.Select(node => node with { Criticality = null, Pinned = null, Size = null })],
            Edges = [],
            GroupPlaces = null,
            BlockPlaces = null,
            Layout = TopologyLayouts.Open,
        };
    }
}
