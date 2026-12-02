namespace Veyra.Query.Traces.Api;

/// <summary>
/// An N+1 in one trace (VEY-99): one database statement run again and again under one span, as a lazy load inside a
/// loop does. Ten or more times count. It carries what the trace screen needs to say how to fix it (VEY-166).
/// </summary>
/// <param name="ParentSpanId">The span the statements ran under.</param>
/// <param name="Statement">
/// The statement: its <c>db.query.summary</c>, else its <c>db.query.text</c> or <c>db.statement</c>, else the span's
/// name.
/// </param>
/// <param name="Count">How many times it ran there.</param>
/// <param name="TotalMs">How long the runs took together, in milliseconds.</param>
/// <param name="MedianMs">The median run, in milliseconds.</param>
/// <param name="MaxMs">The slowest run, in milliseconds.</param>
/// <param name="FirstSpanId">The first run, which the waterfall's folded row is.</param>
/// <param name="SlowestSpanId">The slowest run.</param>
/// <param name="Language">
/// The <c>telemetry.sdk.language</c> of the service that ran it, such as <c>dotnet</c> or <c>java</c>, so the advice
/// can be written in its terms; <see langword="null"/> when the SDK did not say.
/// </param>
/// <param name="DbSystem">The database it ran on, such as <c>mssql</c>, when the span said.</param>
public sealed record RepeatResponse(
    string ParentSpanId,
    string Statement,
    int Count,
    double TotalMs,
    double MedianMs,
    double MaxMs,
    string FirstSpanId,
    string SlowestSpanId,
    string? Language,
    string? DbSystem);
