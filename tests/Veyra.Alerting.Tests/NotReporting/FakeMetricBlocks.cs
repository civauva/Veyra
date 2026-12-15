using Veyra.Core.Alerts;
using Veyra.Core.Metrics;
using Veyra.Core.Security;
using Veyra.Core.Telemetry;

namespace Veyra.Alerting.Tests.NotReporting;

/// <summary>Answers the inventory of blocks with the ones a test gives it; nothing else is read.</summary>
internal sealed class FakeMetricBlocks : IMetricSearch
{
    /// <summary>The blocks the inventory lists.</summary>
    public List<MetricBlockSeen> Blocks { get; } = [];

    /// <summary>Forgets every block.</summary>
    public void Clear() => Blocks.Clear();

    /// <summary>Adds a block that sent figures from a month ago until a time.</summary>
    /// <param name="block">The block.</param>
    /// <param name="lastSeen">When its figures last arrived.</param>
    public void Add(TelemetryBlock block, DateTimeOffset lastSeen) =>
        Blocks.Add(new MetricBlockSeen(
            block,
            "production",
            null,
            [],
            1,
            new Dictionary<string, string>(),
            lastSeen.AddDays(-30),
            lastSeen));

    /// <inheritdoc />
    public Task<IReadOnlyList<MetricBlockSeen>> ListBlocksAsync(
        IReadOnlyList<AlertBlockKind> kinds,
        DateTimeOffset firstSeenBefore,
        CancellationToken cancellationToken) =>
        Task.FromResult<IReadOnlyList<MetricBlockSeen>>(Blocks
            .Where(block => kinds.Contains(block.Block.Kind) && block.FirstSeen < firstSeenBefore)
            .ToList());

    /// <inheritdoc />
    public Task<IReadOnlyList<MetricSeries>> FindSeriesAsync(
        MetricSeriesQuery query,
        CancellationToken cancellationToken) =>
        throw new NotSupportedException();

    /// <inheritdoc />
    public Task<IReadOnlyList<MetricBucket>> ReadBucketsAsync(
        IReadOnlyList<long> seriesIds,
        DateTimeOffset windowStart,
        DateTimeOffset windowEnd,
        TimeSpan bucketSize,
        CancellationToken cancellationToken) =>
        throw new NotSupportedException();

    /// <inheritdoc />
    public Task<IReadOnlyList<MetricName>> ListNamesAsync(
        string? search,
        DateTimeOffset seenSince,
        IReadOnlyList<string>? environments,
        VisibleBlocks? blocks,
        CancellationToken cancellationToken) =>
        throw new NotSupportedException();

    /// <inheritdoc />
    public Task<MetricStorageUsage> GetUsageAsync(DateTimeOffset now, CancellationToken cancellationToken) =>
        throw new NotSupportedException();
}
