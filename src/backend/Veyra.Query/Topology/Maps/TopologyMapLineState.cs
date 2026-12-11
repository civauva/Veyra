namespace Veyra.Query.Topology.Maps;

/// <summary>What was seen on a topology map's line (ADR 0078): the calls between the two linked blocks.</summary>
/// <param name="Id">The line's ID on the topology map.</param>
/// <param name="Seen">Whether calls were seen between its blocks in the range; false for a line drawn only.</param>
/// <param name="Edge">The dependency map's line it matches, which opens its calls, or null.</param>
/// <param name="CallsPerSecond">Its calls a second.</param>
/// <param name="ErrorRatio">The share of them that failed.</param>
/// <param name="P95Ms">Their 95th percentile.</param>
/// <param name="Health"><c>ok</c>, <c>degraded</c>, or <c>failing</c>, when seen.</param>
public sealed record TopologyMapLineState(
    string Id,
    bool Seen,
    string? Edge = null,
    double? CallsPerSecond = null,
    double? ErrorRatio = null,
    double? P95Ms = null,
    string? Health = null);
