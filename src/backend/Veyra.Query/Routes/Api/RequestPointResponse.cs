namespace Veyra.Query.Routes.Api;

/// <summary>One dot of a route's dot chart, which opens its request.</summary>
/// <param name="TraceId">The trace ID.</param>
/// <param name="SpanId">The request's server span ID.</param>
/// <param name="Start">When it started.</param>
/// <param name="DurationMs">How long it took.</param>
/// <param name="Failed">Whether it failed.</param>
public sealed record RequestPointResponse(
    string TraceId,
    string SpanId,
    DateTimeOffset Start,
    double DurationMs,
    bool Failed);
