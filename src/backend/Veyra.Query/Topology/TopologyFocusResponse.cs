namespace Veyra.Query.Topology;

/// <summary>A block's place on the map: what breaks if it fails, and what may be the cause (ADR 0043).</summary>
/// <param name="Node">The focused node.</param>
/// <param name="BlastRadius">The callers that would break if it fails, two hops upstream.</param>
/// <param name="Suspects">What it calls, two hops downstream, which may be the cause.</param>
public sealed record TopologyFocusResponse(
    string Node,
    IReadOnlyList<string> BlastRadius,
    IReadOnlyList<string> Suspects);
