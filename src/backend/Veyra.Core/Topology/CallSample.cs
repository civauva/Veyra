namespace Veyra.Core.Topology;

/// <summary>
/// One call kept as an example of its line (ADR 0069): the slowest or the newest failed call of a minute.
/// </summary>
/// <param name="Start">When it started.</param>
/// <param name="TraceId">Its trace.</param>
/// <param name="SpanId">Its span.</param>
/// <param name="DurationMs">How long it took.</param>
/// <param name="Failed">Whether it failed.</param>
/// <param name="Name">The span's name, or its <c>db.query.summary</c>.</param>
/// <param name="Summarized">Whether <c>db.query.summary</c> named it, so the name holds no SQL text (ADR 0047).</param>
/// <param name="Route">The route of the request it ran in, when known.</param>
/// <param name="Status">Its HTTP status code or <c>error.type</c>, when it had one.</param>
/// <param name="Message">The span's status message, cut to 300 characters, when it had one.</param>
public sealed record CallSample(
    DateTimeOffset Start,
    string TraceId,
    string SpanId,
    double DurationMs,
    bool Failed,
    string Name,
    bool Summarized,
    string? Route,
    string? Status,
    string? Message);
