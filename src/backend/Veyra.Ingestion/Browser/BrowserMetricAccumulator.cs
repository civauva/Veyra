using System.Text;
using Google.Protobuf.Collections;
using OpenTelemetry.Proto.Collector.Metrics.V1;
using OpenTelemetry.Proto.Common.V1;
using OpenTelemetry.Proto.Metrics.V1;

namespace Veyra.Ingestion.Browser;

/// <summary>
/// Adds up the delta histograms of every visitor of a browser app into one cumulative series per app, metric, and page
/// (ADR 0042), as the Collector's <c>deltatocumulative</c> processor does. Storage reads a series as one cumulative
/// stream; a browser starts its own at every page load, so thousands of them in one series would make its
/// percentiles wrong.
/// </summary>
/// <remarks>
/// <list type="bullet">
/// <item>A running histogram is kept per series: resource, metric name and unit, point attributes, and bounds. It
/// starts when its first delta arrives and again after a restart of Veyra, which reading treats as a restart.</item>
/// <item>Cumulative histograms and sums, the SDK's default, are first turned into deltas per page load by
/// <see cref="BrowserCumulativeDeltas"/> (ADR 0087).</item>
/// <item>Gauges and delta sums pass as they are; storage adds up delta sums itself.</item>
/// <item>At most <c>maxSeries</c> running histograms are kept; points of new series beyond that are refused.</item>
/// </list>
/// The request is changed in place, after the filter of <see cref="BrowserScrubber"/> has set its resource.
/// </remarks>
/// <param name="clock">The clock for points without a time.</param>
/// <param name="maxSeries">The most running histograms kept.</param>
internal sealed class BrowserMetricAccumulator(TimeProvider clock, int maxSeries = BrowserMetricAccumulator.MaxSeries)
{
    /// <summary>The most running histograms kept by default.</summary>
    public const int MaxSeries = 10_000;

    /// <summary>The reason sent back for points of new series beyond the limit.</summary>
    public const string LimitReason = "Too many browser metric series; points of new series are refused (ADR 0042).";

    private readonly Lock _gate = new();

    private readonly Dictionary<string, Running> _series = new(StringComparer.Ordinal);

    private readonly BrowserCumulativeDeltas _deltas = new();

    /// <summary>
    /// Turns the request's delta histograms into running cumulative ones and removes what cannot be kept.
    /// </summary>
    /// <param name="request">The decoded and filtered request; changed in place.</param>
    /// <returns>How many points were refused, and why.</returns>
    public BrowserRefusal Accumulate(ExportMetricsServiceRequest request)
    {
        ArgumentNullException.ThrowIfNull(request);

        var refused = 0;
        var reasons = new SortedSet<string>(StringComparer.Ordinal);

        foreach (var resourceMetrics in request.ResourceMetrics)
        {
            var resource = Canonical(resourceMetrics.Resource?.Attributes);

            foreach (var metric in resourceMetrics.ScopeMetrics.SelectMany(scope => scope.Metrics))
            {
                if (metric.DataCase == Metric.DataOneofCase.Sum
                    && metric.Sum.AggregationTemporality == AggregationTemporality.Cumulative)
                {
                    var over = Cumulative(series => _deltas.Sum(
                        $"{resource}\u001e{metric.Name}\u001e{metric.Unit}",
                        metric.Sum,
                        point => Canonical(point.Attributes),
                        series));
                    refused += over;

                    if (over > 0)
                    {
                        reasons.Add(LimitReason);
                    }
                }
                else if (metric.DataCase == Metric.DataOneofCase.Histogram)
                {
                    refused += Histogram(resource, metric, reasons);
                }
            }
        }

        return new BrowserRefusal(refused, reasons.Count > 0 ? string.Join(" ", reasons) : null);
    }

    private int Histogram(string resource, Metric metric, SortedSet<string> reasons)
    {
        var histogram = metric.Histogram;

        var refused = 0;

        if (histogram.AggregationTemporality != AggregationTemporality.Delta)
        {
            refused = Cumulative(now => _deltas.Histogram(
                $"{resource}\u001e{metric.Name}\u001e{metric.Unit}",
                histogram,
                point => $"{Canonical(point.Attributes)}\u001e{string.Join(',', point.ExplicitBounds)}",
                now));

            if (refused > 0)
            {
                reasons.Add(LimitReason);
            }
        }

        var now = (ulong)(clock.GetUtcNow() - DateTimeOffset.UnixEpoch).Ticks * 100;

        lock (_gate)
        {
            for (var index = histogram.DataPoints.Count - 1; index >= 0; index--)
            {
                var point = histogram.DataPoints[index];

                var whole = point.BucketCounts.Count == point.ExplicitBounds.Count + 1;

                if (!whole || !Add(resource, metric, point, now))
                {
                    refused++;
                    reasons.Add(whole ? LimitReason : "A histogram point has one bucket count too many or too few.");
                    histogram.DataPoints.RemoveAt(index);
                }
            }
        }

        histogram.AggregationTemporality = AggregationTemporality.Cumulative;

        return refused;
    }

    /// <summary>Runs a turn of cumulative points into deltas under the lock, at the current time.</summary>
    /// <returns>How many points were refused.</returns>
    private int Cumulative(Func<ulong, int> turn)
    {
        var now = (ulong)(clock.GetUtcNow() - DateTimeOffset.UnixEpoch).Ticks * 100;

        lock (_gate)
        {
            return turn(now);
        }
    }

    /// <summary>Adds one delta point to its running histogram and writes the running total into it.</summary>
    /// <returns><see langword="false"/> when the point starts a new series beyond the limit.</returns>
    private bool Add(string resource, Metric metric, HistogramDataPoint point, ulong now)
    {
        var key = $"{resource}\u001e{metric.Name}\u001e{metric.Unit}\u001e{Canonical(point.Attributes)}\u001e"
            + string.Join(',', point.ExplicitBounds);

        if (!_series.TryGetValue(key, out var running))
        {
            if (_series.Count >= maxSeries)
            {
                return false;
            }

            running = new Running(now, point.BucketCounts.Count);
            _series[key] = running;
        }

        running.Add(point);
        running.WriteInto(point, now);

        return true;
    }

    /// <summary>Attributes as one string, sorted by key, so the same set always gives the same series.</summary>
    private static string Canonical(RepeatedField<KeyValue>? attributes)
    {
        if (attributes is null || attributes.Count == 0)
        {
            return string.Empty;
        }

        var text = new StringBuilder();

        foreach (var attribute in attributes.OrderBy(attribute => attribute.Key, StringComparer.Ordinal))
        {
            text.Append(attribute.Key).Append('=').Append(attribute.Value?.ToString()).Append('\u001f');
        }

        return text.ToString();
    }

    /// <summary>One series' running histogram since it first arrived.</summary>
    private sealed class Running(ulong start, int buckets)
    {
        private readonly ulong[] _counts = new ulong[buckets];

        private ulong _count;

        private double? _sum;

        private double? _min;

        private double? _max;

        public void Add(HistogramDataPoint point)
        {
            for (var index = 0; index < _counts.Length; index++)
            {
                _counts[index] += point.BucketCounts[index];
            }

            _count += point.Count;

            if (point.HasSum)
            {
                _sum = (_sum ?? 0) + point.Sum;
            }

            if (point.HasMin)
            {
                _min = _min is { } min ? Math.Min(min, point.Min) : point.Min;
            }

            if (point.HasMax)
            {
                _max = _max is { } max ? Math.Max(max, point.Max) : point.Max;
            }
        }

        public void WriteInto(HistogramDataPoint point, ulong now)
        {
            point.StartTimeUnixNano = start;
            point.TimeUnixNano = point.TimeUnixNano == 0 ? now : point.TimeUnixNano;
            point.Count = _count;
            point.BucketCounts.Clear();
            point.BucketCounts.Add(_counts);
            point.Exemplars.Clear();

            if (_sum is { } sum)
            {
                point.Sum = sum;
            }

            if (_min is { } min)
            {
                point.Min = min;
            }

            if (_max is { } max)
            {
                point.Max = max;
            }
        }
    }
}
