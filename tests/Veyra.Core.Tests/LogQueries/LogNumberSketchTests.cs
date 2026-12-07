using Veyra.Core.LogQueries;

namespace Veyra.Core.Tests.LogQueries;

/// <summary>
/// The sketch of an indexed number (ADR 0060 section 8): buckets that grow by 2^(1/16), merged exactly over any range,
/// so a percentile is within 2.2% and the count, average, least, and greatest values are exact.
/// </summary>
public class LogNumberSketchTests
{
    [Fact]
    public void BucketOf_Zero_IsItsOwnBucket()
    {
        Assert.Equal(0, LogNumberSketch.BucketOf(0));
    }

    [Fact]
    public void BucketOf_OrdersValuesAsNumbersAre()
    {
        double[] values = [-1000, -2, -0.5, 0, 0.001, 1, 1.04, 1.05, 2, 1000, 1e12];

        var buckets = values.Select(LogNumberSketch.BucketOf).ToList();

        Assert.Equal(buckets.Order().ToList(), buckets);
        Assert.Equal(buckets.Count, buckets.Distinct().Count() + 1);
    }

    [Fact]
    public void Summarize_Buckets_GivesExactFiguresAndPercentilesWithinTheirError()
    {
        var values = Enumerable.Range(1, 10_000).Select(index => index * 0.37).ToList();
        var buckets = values
            .GroupBy(LogNumberSketch.BucketOf)
            .Select(group => new LogNumberBucket(
                group.Key,
                group.Count(),
                group.Sum(),
                group.Min(),
                group.Max()))
            .ToList();

        var summary = LogNumberSketch.Summarize(buckets);

        Assert.Equal(10_000, summary.Count);
        Assert.Equal(values.Average(), summary.Avg, 6);
        Assert.Equal(0.37, summary.Min);
        Assert.Equal(3700, summary.Max, 6);
        Assert.InRange(summary.P50, 1850 * 0.978, 1850 * 1.022);
        Assert.InRange(summary.P95, 3515 * 0.978, 3515 * 1.022);
        Assert.InRange(summary.P99, 3663 * 0.978, 3663 * 1.022);
    }

    [Fact]
    public void Summarize_SplitBucketsOfTheSameKey_MergeExactly()
    {
        LogNumberBucket[] buckets =
        [
            new(LogNumberSketch.BucketOf(10), 2, 20.2, 10, 10.2),
            new(LogNumberSketch.BucketOf(10), 1, 10.1, 10.1, 10.1),
        ];

        var summary = LogNumberSketch.Summarize(buckets);

        Assert.Equal(3, summary.Count);
        Assert.Equal(10.1, summary.Avg, 9);
        Assert.Equal((10, 10.2), (summary.Min, summary.Max));
        Assert.InRange(summary.P50, 10, 10.2);
    }

    [Fact]
    public void Summarize_NoBuckets_IsEmpty()
    {
        Assert.Equal(0, LogNumberSketch.Summarize([]).Count);
    }

    [Theory]
    [InlineData(LogQueryMeasureKind.Count, 3)]
    [InlineData(LogQueryMeasureKind.Avg, 2)]
    [InlineData(LogQueryMeasureKind.Min, 1)]
    [InlineData(LogQueryMeasureKind.Max, 3)]
    public void Measure_Kind_PicksItsFigure(LogQueryMeasureKind kind, double expected)
    {
        LogNumberBucket[] buckets =
        [
            new(LogNumberSketch.BucketOf(1), 1, 1, 1, 1),
            new(LogNumberSketch.BucketOf(2), 1, 2, 2, 2),
            new(LogNumberSketch.BucketOf(3), 1, 3, 3, 3),
        ];

        Assert.Equal(expected, LogNumberSketch.Summarize(buckets).Of(kind));
    }
}
