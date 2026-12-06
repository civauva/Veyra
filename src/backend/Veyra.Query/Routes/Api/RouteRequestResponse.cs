namespace Veyra.Query.Routes.Api;

/// <summary>One request of a route: its server span, with what it waited on longest.</summary>
/// <param name="TraceId">The trace ID, which opens the trace.</param>
/// <param name="SpanId">The request's server span ID, which opens the span in the trace.</param>
/// <param name="Start">When it started.</param>
/// <param name="DurationMs">How long it took.</param>
/// <param name="Failed">Whether its span has error status.</param>
/// <param name="StatusCode">The HTTP status it answered with, when recorded.</param>
/// <param name="Instance">The instance that answered: <c>service.instance.id</c>, or the host.</param>
/// <param name="Environment">Its environment.</param>
/// <param name="Spans">How many spans its trace has; null when not counted yet.</param>
/// <param name="WaitingOn">The target its calls took longest on while it ran; null when it called nothing.</param>
public sealed record RouteRequestResponse(
    string TraceId,
    string SpanId,
    DateTimeOffset Start,
    double DurationMs,
    bool Failed,
    int? StatusCode,
    string? Instance,
    string? Environment,
    int? Spans,
    RequestWaitResponse? WaitingOn);
