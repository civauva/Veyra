using Veyra.Core.Alerts;

namespace Veyra.Core.Advice;

/// <summary>
/// Everything one read found of one source on one block (ADR 0067). It replaces the block's findings of the source:
/// what it holds is found, and what it no longer holds is gone.
/// </summary>
/// <param name="Source">One of the <see cref="FindingSources"/>.</param>
/// <param name="Environment">The block's environment, or <see langword="null"/> when its telemetry names none.</param>
/// <param name="Kind">The kind of block.</param>
/// <param name="Name">The block's name; for a database server, its engine and server.</param>
/// <param name="At">When the read ran.</param>
/// <param name="Findings">What it found; each key at most once, or the first of a key counts.</param>
public sealed record FindingSet(
    string Source,
    string? Environment,
    AlertBlockKind Kind,
    string Name,
    DateTimeOffset At,
    IReadOnlyList<FoundFinding> Findings);
