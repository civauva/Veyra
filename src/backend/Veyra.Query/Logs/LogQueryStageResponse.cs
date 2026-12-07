namespace Veyra.Query.Logs;

/// <summary>
/// The stage of a parsed log query, after its <c>|</c> (ADR 0060 section 1), for the bar and Explore.
/// </summary>
/// <param name="GroupBy">The fields counted by, in order.</param>
/// <param name="Measure">The measure, or <see langword="null"/> to count lines.</param>
/// <param name="Start">Where the stage starts in the query, at its <c>|</c>.</param>
/// <param name="End">Where it ends, exclusive.</param>
public sealed record LogQueryStageResponse(
    IReadOnlyList<LogQueryStageFieldResponse> GroupBy,
    LogQueryMeasureResponse? Measure,
    int Start,
    int End);
