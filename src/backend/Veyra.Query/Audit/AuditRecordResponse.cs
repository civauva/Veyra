using Veyra.Core.Audit;

namespace Veyra.Query.Audit;

/// <summary>One audit record as the audit trail screen shows it (VEY-100, ADR 0041).</summary>
/// <param name="Sequence">Its number in the chain.</param>
/// <param name="ChainedAt">When Veyra stored and chained it.</param>
/// <param name="Time">When it happened, as the sender recorded it.</param>
/// <param name="Service">The application that sent it.</param>
/// <param name="Environment">Its environment, or <see langword="null"/>.</param>
/// <param name="Action">What happened, such as <c>audit.role.granted</c>.</param>
/// <param name="Actor">Who did it, or <see langword="null"/>.</param>
/// <param name="Target">What it was done to, or <see langword="null"/>.</param>
/// <param name="Outcome">Whether it worked, or <see langword="null"/>.</param>
/// <param name="Body">The record's text.</param>
/// <param name="TraceId">The trace it happened in, or <see langword="null"/>.</param>
/// <param name="SpanId">The span it happened in, or <see langword="null"/>.</param>
/// <param name="Attributes">Every attribute, as it arrived; empty in a list, whole for one record.</param>
/// <param name="ResourceAttributes">The sender's resource attributes; empty in a list, whole for one record.</param>
/// <param name="PreviousHash">The hash of the record before it.</param>
/// <param name="Hash">Its own hash.</param>
public sealed record AuditRecordResponse(
    long Sequence,
    DateTimeOffset ChainedAt,
    DateTimeOffset Time,
    string Service,
    string? Environment,
    string Action,
    string? Actor,
    string? Target,
    string? Outcome,
    string Body,
    string? TraceId,
    string? SpanId,
    IReadOnlyDictionary<string, string> Attributes,
    IReadOnlyDictionary<string, string> ResourceAttributes,
    string PreviousHash,
    string Hash)
{
    /// <summary>Copies a chained record.</summary>
    /// <param name="chained">The record.</param>
    /// <param name="whole">Whether to include its attributes.</param>
    /// <returns>The response.</returns>
    internal static AuditRecordResponse From(ChainedAuditRecord chained, bool whole)
    {
        var record = chained.Record;
        IReadOnlyDictionary<string, string> none = new Dictionary<string, string>();

        return new AuditRecordResponse(
            chained.Sequence,
            chained.ChainedAt,
            record.Time,
            record.ServiceName,
            record.Environment,
            record.Action,
            record.Actor,
            record.Target,
            record.Outcome,
            record.Body,
            record.TraceId,
            record.SpanId,
            whole ? record.Attributes : none,
            whole ? record.ResourceAttributes : none,
            chained.PreviousHash,
            chained.Hash);
    }
}
