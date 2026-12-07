namespace Veyra.Core.LogQueries;

/// <summary>A measure of a numeric property in a query's stage, such as <c>p95 of Elapsed</c> (ADR 0060).</summary>
/// <param name="Kind">What is measured.</param>
/// <param name="Field">The property, always a record attribute.</param>
/// <param name="Start">Where the measure starts in the query.</param>
/// <param name="End">Where it ends, exclusive.</param>
public sealed record LogQueryMeasure(LogQueryMeasureKind Kind, LogQueryStageField Field, int Start, int End);
