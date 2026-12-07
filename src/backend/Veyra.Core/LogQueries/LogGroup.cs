namespace Veyra.Core.LogQueries;

/// <summary>One group of a grouping: its values, its lines, and its measure (ADR 0060 section 8).</summary>
/// <param name="Values">
/// The value of each field counted by, in the stage's order: a level by its name, <see langword="null"/> for lines
/// without an environment. Lines without a host or a property counted by are not counted.
/// </param>
/// <param name="Records">How many lines.</param>
/// <param name="Measure">The stage's measure over the group's lines, or <see langword="null"/> without one.</param>
public sealed record LogGroup(IReadOnlyList<string?> Values, long Records, LogNumberSummary? Measure);
