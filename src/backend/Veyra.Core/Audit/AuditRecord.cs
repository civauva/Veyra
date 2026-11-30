namespace Veyra.Core.Audit;

/// <summary>
/// One audit record as an application sent it (VEY-100, ADR 0041): who did what to what, kept apart from the logs.
/// </summary>
/// <param name="Time">When it happened, as the sender recorded it.</param>
/// <param name="ServiceName">The application that sent it (<c>service.name</c>).</param>
/// <param name="Environment">Its <c>deployment.environment.name</c>, or <see langword="null"/>.</param>
/// <param name="Action">What happened: the record's <c>event.name</c>, such as <c>audit.role.granted</c>.</param>
/// <param name="Actor">Who did it (<c>enduser.id</c>), or <see langword="null"/>.</param>
/// <param name="Target">What it was done to (<c>audit.target</c>), or <see langword="null"/>.</param>
/// <param name="Outcome">Whether it worked (<c>audit.outcome</c>), or <see langword="null"/>.</param>
/// <param name="Body">The record's text.</param>
/// <param name="TraceId">The trace it happened in, or <see langword="null"/>.</param>
/// <param name="SpanId">The span it happened in, or <see langword="null"/>.</param>
/// <param name="Attributes">Every attribute, as it arrived.</param>
/// <param name="ResourceAttributes">The sender's resource attributes.</param>
public sealed record AuditRecord(
    DateTimeOffset Time,
    string ServiceName,
    string? Environment,
    string Action,
    string? Actor,
    string? Target,
    string? Outcome,
    string Body,
    string? TraceId,
    string? SpanId,
    IReadOnlyDictionary<string, string> Attributes,
    IReadOnlyDictionary<string, string> ResourceAttributes);
