namespace Veyra.Query.Topology;

/// <summary>A line's calls in one step of the window (ADR 0069).</summary>
/// <param name="Start">When the step starts.</param>
/// <param name="Calls">How many calls started in it.</param>
/// <param name="Errors">How many of them failed.</param>
/// <param name="P95Ms">Their 95th percentile, or null.</param>
public sealed record TopologyFlowStepResponse(DateTimeOffset Start, long Calls, long Errors, double? P95Ms);
