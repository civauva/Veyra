namespace Veyra.Core.Audit;

/// <summary>An audit record as the store keeps it: its place in the hash chain (ADR 0041).</summary>
/// <param name="Sequence">Its number in the chain; one more than the record before it.</param>
/// <param name="ChainedAt">When Veyra stored and chained it.</param>
/// <param name="Record">The record.</param>
/// <param name="PreviousHash">The hash of the record before it, as 64 hexadecimal characters.</param>
/// <param name="Hash">Its own hash: SHA-256 of the previous hash and its content.</param>
public sealed record ChainedAuditRecord(
    long Sequence,
    DateTimeOffset ChainedAt,
    AuditRecord Record,
    string PreviousHash,
    string Hash);
