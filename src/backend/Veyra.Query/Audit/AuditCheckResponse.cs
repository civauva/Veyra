using Veyra.Core.Audit;

namespace Veyra.Query.Audit;

/// <summary>A check of the audit trail's hash chain (ADR 0041).</summary>
/// <param name="At">When it ran.</param>
/// <param name="Records">How many records it read.</param>
/// <param name="Intact">Whether every hash matched and no number was missing.</param>
/// <param name="FirstBad">The first record that did not match, or <see langword="null"/>.</param>
/// <param name="LastSequence">The newest record checked, or <see langword="null"/>.</param>
/// <param name="LastHash">Its hash, to copy elsewhere, or <see langword="null"/>.</param>
public sealed record AuditCheckResponse(
    DateTimeOffset At,
    long Records,
    bool Intact,
    long? FirstBad,
    long? LastSequence,
    string? LastHash)
{
    /// <summary>Copies a check.</summary>
    /// <param name="check">The check.</param>
    /// <returns>The response.</returns>
    internal static AuditCheckResponse From(AuditCheck check) => new(
        check.At,
        check.Records,
        check.Intact,
        check.FirstBad,
        check.LastSequence,
        check.LastHash);
}
