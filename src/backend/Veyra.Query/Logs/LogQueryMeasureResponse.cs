namespace Veyra.Query.Logs;

/// <summary>The measure of a log query's stage, such as <c>p95 of Elapsed</c> (ADR 0060 section 1).</summary>
/// <param name="Kind">
/// <c>count</c>, <c>avg</c>, <c>min</c>, <c>max</c>, <c>p50</c>, <c>p90</c>, <c>p95</c>, or <c>p99</c>.
/// </param>
/// <param name="Field">The measured property.</param>
/// <param name="Start">Where the measure starts in the query.</param>
/// <param name="End">Where it ends, exclusive.</param>
public sealed record LogQueryMeasureResponse(string Kind, LogQueryStageFieldResponse Field, int Start, int End);
