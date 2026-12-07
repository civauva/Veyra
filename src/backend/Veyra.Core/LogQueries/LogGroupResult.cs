namespace Veyra.Core.LogQueries;

/// <summary>A counted grouping: its groups, the rest, and its chart (ADR 0060 section 8).</summary>
/// <param name="Source">Whether it was counted from the counts or from the lines.</param>
/// <param name="BucketSize">The width of the chart's buckets.</param>
/// <param name="Groups">
/// The groups with the most lines, most first, at most <see cref="LogGroupRequest.MaxGroups"/>.
/// </param>
/// <param name="Rest">
/// The other groups summed, with no values, or <see langword="null"/> when every group is listed.
/// </param>
/// <param name="Buckets">The window's buckets, oldest first, empty ones included.</param>
/// <param name="Total">Every line counted, the rest included.</param>
/// <param name="MoreValues">
/// Whether a property had more values in an hour than the counts keep one by one, so some of its lines are in the
/// rest whatever their value.
/// </param>
public sealed record LogGroupResult(
    LogGroupSource Source,
    TimeSpan BucketSize,
    IReadOnlyList<LogGroup> Groups,
    LogGroup? Rest,
    IReadOnlyList<LogGroupBucket> Buckets,
    long Total,
    bool MoreValues);
