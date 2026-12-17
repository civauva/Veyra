using Microsoft.Extensions.Time.Testing;
using OpenTelemetry.Proto.Collector.Metrics.V1;
using OpenTelemetry.Proto.Common.V1;
using OpenTelemetry.Proto.Metrics.V1;
using OpenTelemetry.Proto.Resource.V1;
using Veyra.Ingestion.Browser;
using Veyra.Ingestion.Tests.Otlp;

namespace Veyra.Ingestion.Tests.Browser;

/// <summary>
/// Browser metrics (ADR 0042): every visitor's delta histogram added up into one cumulative series per page.
/// </summary>
public class BrowserMetricAccumulatorTests
{
    private readonly FakeTimeProvider _clock = new(new DateTimeOffset(2026, 11, 30, 12, 0, 0, TimeSpan.Zero));

    [Fact]
    public void Accumulate_DeltasFromTwoVisitors_BecomeOneRunningCumulativeHistogram()
    {
        var accumulator = new BrowserMetricAccumulator(_clock);
        var first = Request(Delta("/vehicles/{id}", [1, 0, 0]));
        var second = Request(Delta("/vehicles/{id}", [0, 2, 1]));

        accumulator.Accumulate(first);
        accumulator.Accumulate(second);

        var histogram = Histogram(second);
        Assert.Equal(AggregationTemporality.Cumulative, histogram.AggregationTemporality);
        Assert.Equal([1UL, 2UL, 1UL], histogram.DataPoints[0].BucketCounts);
        Assert.Equal(4UL, histogram.DataPoints[0].Count);
        Assert.Equal(Histogram(first).DataPoints[0].StartTimeUnixNano, histogram.DataPoints[0].StartTimeUnixNano);
    }

    [Fact]
    public void Accumulate_OtherPage_HasItsOwnRunningHistogram()
    {
        var accumulator = new BrowserMetricAccumulator(_clock);
        accumulator.Accumulate(Request(Delta("/vehicles/{id}", [5, 0, 0])));
        var other = Request(Delta("/drivers", [0, 1, 0]));

        accumulator.Accumulate(other);

        Assert.Equal([0UL, 1UL, 0UL], Histogram(other).DataPoints[0].BucketCounts);
    }

    [Fact]
    public void Accumulate_CumulativeHistogramsOfOnePage_AddOnlyWhatEachPointAdded()
    {
        // ADR 0087: the SDK's default; one page load's running totals are turned into deltas first.
        var accumulator = new BrowserMetricAccumulator(_clock);
        var first = Cumulative(Request(Delta("/", [1, 0, 0])));
        var second = Cumulative(Request(Delta("/", [1, 1, 0])));

        var refusedFirst = accumulator.Accumulate(first);
        var refusedSecond = accumulator.Accumulate(second);

        Assert.Equal(0, refusedFirst.Points + refusedSecond.Points);
        Assert.Equal([1UL, 1UL, 0UL], Histogram(second).DataPoints[0].BucketCounts);
        Assert.Equal(2UL, Histogram(second).DataPoints[0].Count);
    }

    [Fact]
    public void Accumulate_CumulativeHistogramsOfTwoPageLoads_AddUp()
    {
        var accumulator = new BrowserMetricAccumulator(_clock);
        var other = Delta("/", [0, 1, 0]);
        other.StartTimeUnixNano += 5_000_000_000;
        accumulator.Accumulate(Cumulative(Request(Delta("/", [1, 0, 0]))));
        var second = Cumulative(Request(other));

        accumulator.Accumulate(second);

        Assert.Equal([1UL, 1UL, 0UL], Histogram(second).DataPoints[0].BucketCounts);
    }

    [Fact]
    public void Accumulate_UnchangedCumulativeHistogram_AddsNothing()
    {
        var accumulator = new BrowserMetricAccumulator(_clock);
        accumulator.Accumulate(Cumulative(Request(Delta("/", [1, 0, 0]))));
        var again = Cumulative(Request(Delta("/", [1, 0, 0])));

        var refused = accumulator.Accumulate(again);

        Assert.Equal(0, refused.Points);
        Assert.Empty(Histogram(again).DataPoints);
    }

    [Fact]
    public void Accumulate_CumulativeSum_BecomesWhatItAddedSinceItsLastPoint()
    {
        var accumulator = new BrowserMetricAccumulator(_clock);
        accumulator.Accumulate(SumRequest(3));
        var second = SumRequest(5);

        var refused = accumulator.Accumulate(second);

        var sum = second.ResourceMetrics[0].ScopeMetrics[0].Metrics[0].Sum;
        Assert.Equal(0, refused.Points);
        Assert.Equal(AggregationTemporality.Delta, sum.AggregationTemporality);
        Assert.Equal(2, Assert.Single(sum.DataPoints).AsInt);
    }

    [Fact]
    public void Accumulate_BeyondTheLimit_RefusesNewSeriesOnly()
    {
        var accumulator = new BrowserMetricAccumulator(_clock, maxSeries: 1);
        accumulator.Accumulate(Request(Delta("/a", [1, 0, 0])));

        var refused = accumulator.Accumulate(Request(Delta("/b", [1, 0, 0])));
        var known = accumulator.Accumulate(Request(Delta("/a", [1, 0, 0])));

        Assert.Equal(1, refused.Points);
        Assert.Equal(0, known.Points);
    }

    [Fact]
    public void Accumulate_OtherBounds_StartAnotherRunningHistogram()
    {
        var accumulator = new BrowserMetricAccumulator(_clock);
        accumulator.Accumulate(Request(Delta("/", [1, 0, 0])));
        var other = Delta("/", [0, 0, 0, 1]);
        other.ExplicitBounds.Add(9000);
        var request = Request(other);

        accumulator.Accumulate(request);

        Assert.Equal([0UL, 0UL, 0UL, 1UL], Histogram(request).DataPoints[0].BucketCounts);
    }

    private static HistogramDataPoint Delta(string page, ulong[] counts)
    {
        var point = new HistogramDataPoint
        {
            StartTimeUnixNano = OtlpRequests.UnixNanos(OtlpRequests.Noon),
            TimeUnixNano = OtlpRequests.UnixNanos(OtlpRequests.Noon.AddMinutes(1)),
            Count = counts.Aggregate(0UL, (total, count) => total + count),
            Sum = 1000,
        };
        point.ExplicitBounds.Add(2500);
        point.ExplicitBounds.Add(4000);
        point.BucketCounts.Add(counts);
        point.Attributes.Add(new KeyValue { Key = "url.template", Value = new AnyValue { StringValue = page } });

        return point;
    }

    private static ExportMetricsServiceRequest Request(params HistogramDataPoint[] points)
    {
        var scope = new ScopeMetrics();

        if (points.Length > 0)
        {
            var histogram = new Histogram { AggregationTemporality = AggregationTemporality.Delta };
            histogram.DataPoints.AddRange(points);
            scope.Metrics.Add(new Metric { Name = "web_vitals.lcp", Unit = "ms", Histogram = histogram });
        }

        var resource = new Resource();
        resource.Attributes.Add(OtlpRequests.Attribute("service.name", "shop-web"));
        var resourceMetrics = new ResourceMetrics { Resource = resource };
        resourceMetrics.ScopeMetrics.Add(scope);
        var request = new ExportMetricsServiceRequest();
        request.ResourceMetrics.Add(resourceMetrics);

        return request;
    }

    private static ExportMetricsServiceRequest Cumulative(ExportMetricsServiceRequest request)
    {
        Histogram(request).AggregationTemporality = AggregationTemporality.Cumulative;

        return request;
    }

    private static ExportMetricsServiceRequest SumRequest(long value)
    {
        var request = Request();
        var sum = new Sum { AggregationTemporality = AggregationTemporality.Cumulative, IsMonotonic = true };
        sum.DataPoints.Add(new NumberDataPoint
        {
            StartTimeUnixNano = OtlpRequests.UnixNanos(OtlpRequests.Noon),
            TimeUnixNano = OtlpRequests.UnixNanos(OtlpRequests.Noon.AddMinutes(1)),
            AsInt = value,
        });
        request.ResourceMetrics[0].ScopeMetrics[0].Metrics.Add(new Metric { Name = "clicks.total", Sum = sum });

        return request;
    }

    private static Histogram Histogram(ExportMetricsServiceRequest request) =>
        request.ResourceMetrics[0].ScopeMetrics[0].Metrics[0].Histogram;
}
