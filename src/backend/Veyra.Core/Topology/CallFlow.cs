namespace Veyra.Core.Topology;

/// <summary>A line's calls over a window, in all and per step (ADR 0069).</summary>
/// <param name="Calls">How many calls started in the window.</param>
/// <param name="Errors">How many of them failed.</param>
/// <param name="P95Milliseconds">Their 95th percentile, or <see langword="null"/> without calls.</param>
/// <param name="Steps">The steps that had calls, oldest first.</param>
public sealed record CallFlow(long Calls, long Errors, double? P95Milliseconds, IReadOnlyList<CallStep> Steps);
