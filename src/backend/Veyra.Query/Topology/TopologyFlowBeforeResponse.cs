namespace Veyra.Query.Topology;

/// <summary>A line's figures in the window of equal length a day earlier (ADR 0069), to say what changed.</summary>
/// <param name="Calls">How many calls it carried.</param>
/// <param name="Errors">How many of them failed.</param>
/// <param name="P95Ms">Their 95th percentile, or null without calls.</param>
public sealed record TopologyFlowBeforeResponse(long Calls, long Errors, double? P95Ms);
