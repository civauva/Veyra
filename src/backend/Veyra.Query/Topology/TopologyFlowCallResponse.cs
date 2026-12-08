namespace Veyra.Query.Topology;

/// <summary>One sample call of a line (ADR 0069), which opens its trace.</summary>
/// <param name="Start">When it started.</param>
/// <param name="TraceId">Its trace.</param>
/// <param name="SpanId">Its span.</param>
/// <param name="DurationMs">How long it took.</param>
/// <param name="Failed">Whether it failed.</param>
/// <param name="Name">Its name; a database statement is hidden for a person whose teams hide SQL text.</param>
/// <param name="Route">The route of the request it ran in, when known.</param>
/// <param name="Status">Its HTTP status code or error type, when it had one.</param>
/// <param name="Message">Why it failed, for a person who may see request details.</param>
public sealed record TopologyFlowCallResponse(
    DateTimeOffset Start,
    string TraceId,
    string SpanId,
    double DurationMs,
    bool Failed,
    string Name,
    string? Route,
    string? Status,
    string? Message);
