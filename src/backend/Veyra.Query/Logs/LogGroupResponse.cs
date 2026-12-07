using Veyra.Core.LogQueries;

namespace Veyra.Query.Logs;

/// <summary>One group of a grouping of log lines (ADR 0060 section 8).</summary>
/// <param name="Values">
/// The value of each field counted by, in the stage's order: a level by its name, <see langword="null"/> for lines
/// without an environment. Empty for the rest and for a measure without fields.
/// </param>
/// <param name="Records">How many lines.</param>
/// <param name="Measure">
/// The measured property's figures over the group's lines: count, average, least, greatest, and percentiles, the
/// percentiles within 2.2% when read from the counts; <see langword="null"/> without a measure.
/// </param>
public sealed record LogGroupResponse(IReadOnlyList<string?> Values, long Records, LogNumberSummary? Measure);
