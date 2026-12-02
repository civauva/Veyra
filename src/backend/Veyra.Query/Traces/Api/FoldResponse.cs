namespace Veyra.Query.Traces.Api;

/// <summary>
/// What a folded row of the waterfall stands for (VEY-166): ten or more sibling spans without children of their own
/// that did the same thing, such as one query run once per item of a loop. The row is the first run; the others are
/// read a page at a time when the row is opened, so a trace of thousands of runs stays one short answer.
/// </summary>
/// <param name="Count">How many runs the row stands for, the first included.</param>
/// <param name="TotalMs">How long the runs took together, in milliseconds.</param>
/// <param name="MedianMs">The median run, in milliseconds.</param>
/// <param name="MaxMs">The slowest run, in milliseconds.</param>
/// <param name="SlowestSpanId">The slowest run.</param>
/// <param name="Failed">How many of the runs ended in an error.</param>
/// <param name="Until">When the last run ended, for the row's bar.</param>
public sealed record FoldResponse(
    int Count,
    double TotalMs,
    double MedianMs,
    double MaxMs,
    string SlowestSpanId,
    int Failed,
    DateTimeOffset Until);
