namespace Veyra.Query.Traces.Api;

/// <summary>
/// An N+1 in one trace (VEY-99): one database statement run again and again under one span, as a lazy load inside a
/// loop does. Ten or more times count.
/// </summary>
/// <param name="ParentSpanId">The span the statements ran under.</param>
/// <param name="Statement">
/// The statement: its <c>db.query.summary</c>, else its <c>db.query.text</c> or <c>db.statement</c>, else the span's
/// name.
/// </param>
/// <param name="Count">How many times it ran there.</param>
/// <param name="TotalMs">How long the runs took together, in milliseconds.</param>
/// <param name="SpanIds">The spans of the runs, by start.</param>
public sealed record RepeatResponse(
    string ParentSpanId,
    string Statement,
    int Count,
    double TotalMs,
    IReadOnlyList<string> SpanIds);
