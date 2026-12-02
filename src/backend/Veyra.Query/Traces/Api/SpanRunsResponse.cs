namespace Veyra.Query.Traces.Api;

/// <summary>One page of the runs a folded row stands for (VEY-166).</summary>
/// <param name="Total">How many runs the row stands for.</param>
/// <param name="Runs">The page of runs, in the order asked for.</param>
public sealed record SpanRunsResponse(int Total, IReadOnlyList<SpanResponse> Runs);
