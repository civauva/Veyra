namespace Veyra.Query.Topology.Catalog;

/// <summary>
/// The hand-made part of the topology (VEY-125, ADR 0043): systems, what someone set on a block, and dependencies
/// telemetry cannot see. Saved whole, so an Editor's Save replaces it at once.
/// </summary>
/// <param name="Systems">The systems that group blocks.</param>
/// <param name="Nodes">What someone set on a block; blocks with nothing set are left out.</param>
/// <param name="Edges">Dependencies telemetry cannot see.</param>
public sealed record TopologyCatalog(
    IReadOnlyList<TopologySystem> Systems,
    IReadOnlyList<TopologyNodeSetting> Nodes,
    IReadOnlyList<TopologyDeclaredEdge> Edges)
{
    /// <summary>An empty catalog, before anyone saved one.</summary>
    public static TopologyCatalog Empty { get; } = new([], [], []);
}
