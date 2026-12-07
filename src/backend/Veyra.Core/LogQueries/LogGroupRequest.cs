using Veyra.Core.Telemetry;

namespace Veyra.Core.LogQueries;

/// <summary>A grouping to count: the lines a query finds, by the fields of its stage (ADR 0060 section 8).</summary>
/// <param name="Query">The window and the filters, the person's blocks among them (ADR 0047).</param>
/// <param name="Stage">What to count by and measure.</param>
/// <param name="BucketSize">The width of the chart's buckets.</param>
public sealed record LogGroupRequest(LogQuery Query, LogQueryStage Stage, TimeSpan BucketSize)
{
    /// <summary>The most groups a grouping lists; the others are summed as the rest.</summary>
    public const int MaxGroups = 20;

    /// <summary>The longest window a grouping reads from the lines; longer ones need counts.</summary>
    public static readonly TimeSpan MaxRecordsWindow = TimeSpan.FromHours(24);
}
