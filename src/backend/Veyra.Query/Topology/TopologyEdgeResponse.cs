namespace Veyra.Query.Topology;

/// <summary>One dependency on the map: <paramref name="From"/> depends on <paramref name="To"/> (ADR 0043).</summary>
/// <param name="Id"><c>from-&gt;to</c>.</param>
/// <param name="From">The node that depends.</param>
/// <param name="To">The node it depends on.</param>
/// <param name="Kind">
/// <c>calls</c>, <c>reads</c>, <c>writes</c>, <c>runs-on</c>, or <c>feeds</c>; <c>watches</c> from an uptime check to the
/// service it watches (VEY-150).
/// </param>
/// <param name="CallsPerSecond">Calls per second over the window, or <see langword="null"/>.</param>
/// <param name="ErrorRatio">The share that failed, or <see langword="null"/>.</param>
/// <param name="P95Ms">The 95th percentile of one call in milliseconds, or <see langword="null"/>.</param>
/// <param name="Health"><c>ok</c>, <c>degraded</c> (1 % errors or more), or <c>failing</c> (5 % or more).</param>
/// <param name="Source">
/// Where it comes from: <c>traces</c>, <c>hosts</c>, <c>agents</c>, <c>declared</c>, or <c>uptime</c>.
/// </param>
/// <param name="Criticality">For a declared edge, its criticality, or <see langword="null"/>.</param>
/// <param name="Note">For a declared edge, why it is there, or <see langword="null"/>.</param>
public sealed record TopologyEdgeResponse(
    string Id,
    string From,
    string To,
    string Kind,
    double? CallsPerSecond,
    double? ErrorRatio,
    double? P95Ms,
    string Health,
    string Source,
    string? Criticality = null,
    string? Note = null);
