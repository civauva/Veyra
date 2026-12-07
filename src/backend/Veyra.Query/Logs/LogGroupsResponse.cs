using Veyra.Core.LogQueries;

namespace Veyra.Query.Logs;

/// <summary>A grouping of log lines, as <c>GET /api/v1/logs/groups</c> answers it (ADR 0060 section 8).</summary>
/// <param name="Source"><c>counts</c> when read from the counts, <c>records</c> when read from the lines.</param>
/// <param name="BucketSeconds">The width of the chart's buckets.</param>
/// <param name="Stage">What was counted by and measured.</param>
/// <param name="Groups">The groups with the most lines, most first, at most 20.</param>
/// <param name="Rest">The other groups summed, without values, or <see langword="null"/> when all are listed.</param>
/// <param name="Buckets">The chart: each bucket's lines per listed group, the rest, and the measures.</param>
/// <param name="Total">Every line counted, the rest included.</param>
/// <param name="MoreValues">
/// Whether a property had more values in an hour than the counts keep one by one, so some lines are in the rest.
/// </param>
public sealed record LogGroupsResponse(
    string Source,
    int BucketSeconds,
    LogQueryStageResponse Stage,
    IReadOnlyList<LogGroupResponse> Groups,
    LogGroupResponse? Rest,
    IReadOnlyList<LogGroupBucket> Buckets,
    long Total,
    bool MoreValues);
