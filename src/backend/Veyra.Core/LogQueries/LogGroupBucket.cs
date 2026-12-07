namespace Veyra.Core.LogQueries;

/// <summary>One bucket of a grouping's chart (ADR 0060 section 8).</summary>
/// <param name="Start">When the bucket starts.</param>
/// <param name="Records">The lines of each group listed, in the groups' order.</param>
/// <param name="Rest">The lines of the groups not listed.</param>
/// <param name="Measures">
/// The stage's measure over each listed group's lines in the bucket, in the groups' order, <see langword="null"/> for
/// a group without lines there; <see langword="null"/> without a measure.
/// </param>
public sealed record LogGroupBucket(
    DateTimeOffset Start,
    IReadOnlyList<long> Records,
    long Rest,
    IReadOnlyList<double?>? Measures);
