namespace Veyra.Core.Audit;

/// <summary>The result of recomputing the audit trail's hash chain from its start (ADR 0041).</summary>
/// <param name="At">When the check ran.</param>
/// <param name="Records">How many records it read.</param>
/// <param name="Intact">Whether every record's hash matched and no number was missing.</param>
/// <param name="FirstBad">The first record that did not match or follows a gap, or <see langword="null"/>.</param>
/// <param name="LastSequence">The newest record checked, or <see langword="null"/> without any.</param>
/// <param name="LastHash">Its hash, to copy elsewhere, or <see langword="null"/> without any.</param>
public sealed record AuditCheck(
    DateTimeOffset At,
    long Records,
    bool Intact,
    long? FirstBad,
    long? LastSequence,
    string? LastHash);
