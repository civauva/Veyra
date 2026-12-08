namespace Veyra.Core.Topology;

/// <summary>A line's calls in one step of a window (ADR 0069).</summary>
/// <param name="Start">When the step starts.</param>
/// <param name="Calls">How many calls started in it.</param>
/// <param name="Errors">How many of them failed.</param>
/// <param name="P95Milliseconds">Their 95th percentile, or <see langword="null"/> without calls.</param>
public sealed record CallStep(DateTimeOffset Start, long Calls, long Errors, double? P95Milliseconds);
