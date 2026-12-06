namespace Veyra.Core.Traces;

/// <summary>One request a service received: its server span.</summary>
/// <param name="TraceId">The trace ID, in lower-case hex.</param>
/// <param name="SpanId">The server span's ID, in lower-case hex.</param>
/// <param name="Start">When the request started.</param>
/// <param name="Duration">How long it took.</param>
/// <param name="Failed">Whether its span has error status.</param>
/// <param name="StatusCode">The HTTP status it answered with, when the span records one.</param>
/// <param name="Instance">The service instance, from <c>service.instance.id</c>, or the host without one.</param>
/// <param name="Environment">The environment it came from.</param>
public sealed record RouteRequest(
    string TraceId,
    string SpanId,
    DateTimeOffset Start,
    TimeSpan Duration,
    bool Failed,
    int? StatusCode,
    string? Instance,
    string? Environment);
