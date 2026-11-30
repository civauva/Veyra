using Veyra.Core.Alerts;
using Veyra.Core.Metrics;

namespace Veyra.Query.Metrics;

/// <summary>
/// Turns stored buckets into what charts show (ADR 0010): rates of counters, levels of gauges, and increases of
/// histograms. Cumulative values are compared with the bucket before; a lower value or a new start time is a restart,
/// except that a database server's own running totals restart only when they fall (ADR 0033).
/// </summary>
internal static class MetricMath
{
    /// <summary>The per-second rate of a monotonic sum in each bucket.</summary>
    /// <param name="series">The series, for its temporality.</param>
    /// <param name="buckets">
    /// Its buckets, oldest first. The first cumulative bucket only serves as the baseline.
    /// </param>
    /// <param name="bucketSize">The width of a bucket, for delta sums.</param>
    /// <returns>The rate per bucket start.</returns>
    public static Dictionary<DateTimeOffset, double> Rates(
        MetricSeries series,
        IReadOnlyList<MetricBucket> buckets,
        TimeSpan bucketSize)
    {
        ArgumentNullException.ThrowIfNull(series);
        ArgumentNullException.ThrowIfNull(buckets);

        var rates = new Dictionary<DateTimeOffset, double>();

        if (series.Temporality == MetricTemporality.Delta)
        {
            foreach (var bucket in buckets)
            {
                rates[bucket.Start] = (bucket.Total ?? 0) / bucketSize.TotalSeconds;
            }

            return rates;
        }

        foreach (var step in Steps(series, buckets))
        {
            rates[step.Start] = step.Increase / step.Seconds;
        }

        return rates;
    }

    /// <summary>
    /// How much a monotonic sum rose in each bucket, such as the deadlocks a server counted. Unlike a rate times the
    /// bucket's width, this stays exact when the bucket's last point is closer to the bucket before than a bucket's
    /// width, as the newest bucket's often is (VEY-103).
    /// </summary>
    /// <param name="series">The series, for its temporality.</param>
    /// <param name="buckets">
    /// Its buckets, oldest first. The first cumulative bucket only serves as the baseline.
    /// </param>
    /// <returns>The rise per bucket start.</returns>
    public static Dictionary<DateTimeOffset, double> Rises(MetricSeries series, IReadOnlyList<MetricBucket> buckets)
    {
        ArgumentNullException.ThrowIfNull(series);
        ArgumentNullException.ThrowIfNull(buckets);

        var rises = new Dictionary<DateTimeOffset, double>();

        if (series.Temporality == MetricTemporality.Delta)
        {
            foreach (var bucket in buckets)
            {
                rises[bucket.Start] = bucket.Total ?? 0;
            }

            return rises;
        }

        foreach (var step in Steps(series, buckets))
        {
            rises[step.Start] = step.Increase;
        }

        return rises;
    }

    /// <summary>The average level of a gauge, or of a sum that can fall, in each bucket.</summary>
    /// <param name="buckets">The buckets.</param>
    /// <returns>The level per bucket start.</returns>
    public static Dictionary<DateTimeOffset, double> Levels(IReadOnlyList<MetricBucket> buckets)
    {
        ArgumentNullException.ThrowIfNull(buckets);

        return buckets
            .Where(bucket => bucket.Average is not null)
            .ToDictionary(bucket => bucket.Start, bucket => bucket.Average!.Value);
    }

    /// <summary>
    /// What a cumulative histogram recorded in each bucket: the last distribution minus the one of the bucket before.
    /// </summary>
    /// <param name="buckets">The buckets, oldest first. The first only serves as the baseline.</param>
    /// <returns>The increase per bucket start.</returns>
    public static Dictionary<DateTimeOffset, Distribution> Increases(IReadOnlyList<MetricBucket> buckets)
    {
        ArgumentNullException.ThrowIfNull(buckets);

        var increases = new Dictionary<DateTimeOffset, Distribution>();

        // A series that began inside its first bucket recorded all it holds there, such as a browser page's running
        // histogram (ADR 0042) or a server that just started; one that began earlier only serves as the baseline.
        if (buckets.Count > 0
            && buckets[0] is { LastHistogram: { } first, LastStart: { } began } opening
            && began >= opening.Start
            && first.Counts.Count == first.Bounds.Count + 1)
        {
            increases[opening.Start] = new Distribution(first.Bounds, [.. first.Counts], first.Sum);
        }

        for (var index = 1; index < buckets.Count; index++)
        {
            var previous = buckets[index - 1].LastHistogram;
            var current = buckets[index].LastHistogram;

            if (previous is null || current is null || current.Counts.Count != current.Bounds.Count + 1)
            {
                continue;
            }

            var comparable = previous.Bounds.SequenceEqual(current.Bounds)
                && previous.Counts.Count == current.Counts.Count;
            var fell = comparable && current.Counts.Where((count, i) => count < previous.Counts[i]).Any();

            if (!comparable || Restarted(buckets[index - 1], buckets[index], fell))
            {
                increases[buckets[index].Start] = new Distribution(current.Bounds, [.. current.Counts], current.Sum);

                continue;
            }

            var counts = current.Counts.Select((count, i) => count - previous.Counts[i]).ToArray();
            var sum = current.Sum is { } after && previous.Sum is { } before ? after - before : (double?)null;

            increases[buckets[index].Start] = new Distribution(current.Bounds, counts, sum);
        }

        return increases;
    }

    /// <summary>Adds up the distributions of several series per bucket, where their bounds agree.</summary>
    /// <param name="perSeries">The increases of each series.</param>
    /// <returns>The combined distribution per bucket start.</returns>
    public static Dictionary<DateTimeOffset, Distribution> Combine(
        IEnumerable<Dictionary<DateTimeOffset, Distribution>> perSeries)
    {
        ArgumentNullException.ThrowIfNull(perSeries);

        var combined = new Dictionary<DateTimeOffset, Distribution>();

        foreach (var series in perSeries)
        {
            foreach (var (start, distribution) in series)
            {
                combined[start] = combined.TryGetValue(start, out var existing)
                    ? existing.Add(distribution)
                    : distribution;
            }
        }

        return combined;
    }

    /// <summary>Adds up several series' values per bucket.</summary>
    /// <param name="perSeries">The values of each series.</param>
    /// <returns>The sum per bucket start, for every bucket at least one series has.</returns>
    public static Dictionary<DateTimeOffset, double> Sum(IEnumerable<Dictionary<DateTimeOffset, double>> perSeries)
    {
        ArgumentNullException.ThrowIfNull(perSeries);

        var sums = new Dictionary<DateTimeOffset, double>();

        foreach (var series in perSeries)
        {
            foreach (var (start, value) in series)
            {
                sums[start] = sums.GetValueOrDefault(start) + value;
            }
        }

        return sums;
    }

    // A cumulative series restarted when its value fell or its start time changed.
    // What a cumulative sum added from each bucket's last point to the next's, and over how many seconds. A value
    // below the one before, or a new start time, is a restart: the new value is then all that was added. A database
    // server's own running total restarts only when it falls: the start time on it is the agent's, which restarts on
    // its own while the server's total runs on (ADR 0033).
    private static IEnumerable<(DateTimeOffset Start, double Increase, double Seconds)> Steps(
        MetricSeries series,
        IReadOnlyList<MetricBucket> buckets)
    {
        var serverTotal = series.Block?.Kind == AlertBlockKind.Database;

        for (var index = 1; index < buckets.Count; index++)
        {
            var previous = buckets[index - 1];
            var current = buckets[index];
            var seconds = (current.LastTimestamp - previous.LastTimestamp).TotalSeconds;

            if (seconds <= 0 || current.LastValue is not { } value || previous.LastValue is not { } before)
            {
                continue;
            }

            var fell = value < before;
            var restarted = serverTotal ? fell : Restarted(previous, current, fell);
            var increase = restarted ? value : value - before;

            yield return (current.Start, increase, seconds);
        }
    }

    private static bool Restarted(MetricBucket previous, MetricBucket current, bool fell) =>
        fell || (previous.LastStart is { } before && current.LastStart is { } after && before != after);
}
