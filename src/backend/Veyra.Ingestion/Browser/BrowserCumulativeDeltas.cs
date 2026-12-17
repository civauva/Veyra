using OpenTelemetry.Proto.Metrics.V1;

namespace Veyra.Ingestion.Browser;

/// <summary>
/// Turns a browser's cumulative histograms and sums into deltas before they are added up (ADR 0087). The OpenTelemetry
/// web SDK sends cumulative points unless told otherwise; each page load is a stream of its own, told apart by its
/// start time.
/// </summary>
/// <remarks>
/// <list type="bullet">
/// <item>The last point of each stream is kept: resource, metric, point attributes, bounds, and start time.</item>
/// <item>The first point of a stream counts whole; a later one counts what it added. A point lower than the last one
/// is a restart and counts whole too.</item>
/// <item>A point that added nothing is removed, not refused.</item>
/// <item>At most <c>maxStreams</c> streams are kept, each for <see cref="KeepFor"/> after its last point; over that,
/// points of new streams are refused.</item>
/// </list>
/// The caller holds the lock: <see cref="BrowserMetricAccumulator"/> calls it inside its own.
/// </remarks>
/// <param name="maxStreams">The most streams kept.</param>
internal sealed class BrowserCumulativeDeltas(int maxStreams = BrowserCumulativeDeltas.MaxStreams)
{
    /// <summary>The most streams kept by default.</summary>
    public const int MaxStreams = 50_000;

    /// <summary>How long a stream is kept after its last point: a page left open sends again within it.</summary>
    public static readonly TimeSpan KeepFor = TimeSpan.FromMinutes(30);

    private readonly Dictionary<string, Last> _streams = new(StringComparer.Ordinal);

    /// <summary>Turns a cumulative histogram's points into deltas in place, and marks it delta.</summary>
    /// <param name="series">The resource, metric, and bounds the points belong to, without their attributes.</param>
    /// <param name="histogram">The histogram; changed in place.</param>
    /// <param name="pointAttributes">The canonical attributes of each point, in order.</param>
    /// <param name="now">The current time, in nanoseconds since the Unix epoch.</param>
    /// <returns>How many points were refused because the limit of streams was reached.</returns>
    public int Histogram(string series, Histogram histogram, Func<HistogramDataPoint, string> pointAttributes, ulong now)
    {
        var refused = 0;

        for (var index = histogram.DataPoints.Count - 1; index >= 0; index--)
        {
            var point = histogram.DataPoints[index];
            var key = $"{series}\u001e{pointAttributes(point)}\u001e{point.StartTimeUnixNano}";
            var counts = point.BucketCounts.ToArray();

            if (!TryRemember(key, counts, point.Sum, now, out var last))
            {
                refused++;
                histogram.DataPoints.RemoveAt(index);

                continue;
            }

            if (last is null || !NotLower(counts, last.Counts))
            {
                continue;
            }

            var added = counts.Select((count, bucket) => count - last.Counts[bucket]).ToArray();

            if (added.All(count => count == 0))
            {
                histogram.DataPoints.RemoveAt(index);

                continue;
            }

            point.BucketCounts.Clear();
            point.BucketCounts.Add(added);
            point.Count = added.Aggregate(0UL, (total, count) => total + count);
            point.Sum -= last.Sum;
        }

        histogram.AggregationTemporality = AggregationTemporality.Delta;

        return refused;
    }

    /// <summary>Turns a cumulative sum's points into deltas in place, and marks it delta.</summary>
    /// <param name="series">The resource and metric the points belong to, without their attributes.</param>
    /// <param name="sum">The sum; changed in place.</param>
    /// <param name="pointAttributes">The canonical attributes of each point, in order.</param>
    /// <param name="now">The current time, in nanoseconds since the Unix epoch.</param>
    /// <returns>How many points were refused because the limit of streams was reached.</returns>
    public int Sum(string series, Sum sum, Func<NumberDataPoint, string> pointAttributes, ulong now)
    {
        var refused = 0;

        for (var index = sum.DataPoints.Count - 1; index >= 0; index--)
        {
            var point = sum.DataPoints[index];
            var key = $"{series}\u001e{pointAttributes(point)}\u001e{point.StartTimeUnixNano}";
            var value = point.ValueCase == NumberDataPoint.ValueOneofCase.AsInt ? point.AsInt : point.AsDouble;

            if (!TryRemember(key, [], value, now, out var last))
            {
                refused++;
                sum.DataPoints.RemoveAt(index);

                continue;
            }

            // A monotonic sum that fell restarted; anything else counts what changed since its last point.
            if (last is null || (sum.IsMonotonic && value < last.Sum))
            {
                continue;
            }

            if (value == last.Sum)
            {
                sum.DataPoints.RemoveAt(index);

                continue;
            }

            if (point.ValueCase == NumberDataPoint.ValueOneofCase.AsInt)
            {
                point.AsInt -= (long)last.Sum;
            }
            else
            {
                point.AsDouble -= last.Sum;
            }
        }

        sum.AggregationTemporality = AggregationTemporality.Delta;

        return refused;
    }

    /// <summary>Keeps a stream's newest point and hands back the one before it.</summary>
    /// <returns><see langword="false"/> when the point starts a new stream beyond the limit.</returns>
    private bool TryRemember(string key, ulong[] counts, double sum, ulong now, out Last? last)
    {
        if (!_streams.TryGetValue(key, out last) && _streams.Count >= maxStreams)
        {
            Forget(now);

            if (_streams.Count >= maxStreams)
            {
                return false;
            }
        }

        _streams[key] = new Last(counts, sum, now);

        return true;
    }

    /// <summary>Drops the streams that sent nothing for <see cref="KeepFor"/>.</summary>
    private void Forget(ulong now)
    {
        var oldest = now - (ulong)KeepFor.Ticks * 100;

        foreach (var key in _streams.Where(pair => pair.Value.At < oldest).Select(pair => pair.Key).ToList())
        {
            _streams.Remove(key);
        }
    }

    private static bool NotLower(ulong[] counts, ulong[] last) =>
        counts.Length == last.Length && counts.Zip(last).All(pair => pair.First >= pair.Second);

    /// <summary>A stream's last point.</summary>
    private sealed record Last(ulong[] Counts, double Sum, ulong At);
}
