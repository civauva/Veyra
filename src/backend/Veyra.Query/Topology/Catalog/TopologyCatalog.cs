namespace Veyra.Query.Topology.Catalog;

/// <summary>
/// The hand-made part of the topology (VEY-125, ADR 0043): systems, what someone set on a block, and dependencies
/// telemetry cannot see. Saved whole, so an Admin's Save replaces it at once, and versioned (ADR 0046), so the map's
/// edit mode and Settings → Topology never overwrite each other.
/// </summary>
/// <param name="Systems">The systems that group blocks.</param>
/// <param name="Nodes">What someone set on a block; blocks with nothing set are left out.</param>
/// <param name="Edges">Dependencies telemetry cannot see.</param>
/// <param name="Version">
/// The catalog's version: 0 before anyone saved it, one more with every save. A save names the version it was made
/// from, and is refused when the catalog has moved on since.
/// </param>
/// <param name="SavedBy">Who saved it last, or <see langword="null"/> before anyone did; ignored in a save.</param>
/// <param name="SavedAt">When it was saved last, or <see langword="null"/>; ignored in a save.</param>
public sealed record TopologyCatalog(
    IReadOnlyList<TopologySystem> Systems,
    IReadOnlyList<TopologyNodeSetting> Nodes,
    IReadOnlyList<TopologyDeclaredEdge> Edges,
    long Version = 0,
    string? SavedBy = null,
    DateTimeOffset? SavedAt = null)
{
    /// <summary>An empty catalog, before anyone saved one.</summary>
    public static TopologyCatalog Empty { get; } = new([], [], []);
}
