namespace Veyra.Core.LogQueries;

/// <summary>
/// The sketch of an indexed number (ADR 0060 section 8): values fall in buckets that grow by 2^(1/16), and each bucket
/// keeps its exact count, sum, least, and greatest value.
/// </summary>
/// <remarks>
/// Buckets of the same number merge by adding their counts and sums, so the sketch of any range is exact to build from
/// hours. A percentile falls in one bucket, whose middle is within 2^(1/32) - 1, about 2.2%, of every value in it; the
/// estimate is kept between the bucket's least and greatest value, so a bucket of one value gives that value. Storage
/// computes the same buckets in SQL for the lines it reads one by one; it is pure code with no I/O.
/// </remarks>
public static class LogNumberSketch
{
    /// <summary>How many buckets each doubling of a value has.</summary>
    public const int PerDoubling = 16;

    // Values nearer zero than 2^-64 fall with zero; the offset keeps every other bucket away from zero, signed.
    private const int _offset = (64 * PerDoubling) + 1;
    private const double _smallest = 5.421010862427522E-20;

    /// <summary>The bucket of a value: zero for zero, above zero for positive values, in the values' order.</summary>
    /// <param name="value">The value; a value that is not a number has no bucket and is never passed.</param>
    /// <returns>The bucket.</returns>
    public static int BucketOf(double value)
    {
        var size = Math.Abs(value);

        if (size < _smallest || double.IsNaN(value))
        {
            return 0;
        }

        var bucket = (int)Math.Floor(Math.Log2(size) * PerDoubling) + _offset;

        return value < 0 ? -bucket : bucket;
    }

    /// <summary>The figures of a number from its buckets, which may repeat a bucket from several hours.</summary>
    /// <param name="buckets">The buckets.</param>
    /// <returns>The summary; <see cref="LogNumberSummary.Empty"/> without values.</returns>
    public static LogNumberSummary Summarize(IEnumerable<LogNumberBucket> buckets)
    {
        var merged = buckets
            .GroupBy(bucket => bucket.Bucket)
            .Select(group => new LogNumberBucket(
                group.Key,
                group.Sum(bucket => bucket.Records),
                group.Sum(bucket => bucket.Total),
                group.Min(bucket => bucket.Least),
                group.Max(bucket => bucket.Most)))
            .Where(bucket => bucket.Records > 0)
            .OrderBy(bucket => bucket.Bucket)
            .ToList();

        var count = merged.Sum(bucket => bucket.Records);

        if (count == 0)
        {
            return LogNumberSummary.Empty;
        }

        return new LogNumberSummary(
            count,
            merged.Sum(bucket => bucket.Total) / count,
            merged[0].Least,
            merged[^1].Most,
            Percentile(merged, count, 0.50),
            Percentile(merged, count, 0.90),
            Percentile(merged, count, 0.95),
            Percentile(merged, count, 0.99));
    }

    // The nearest rank: the value at or above the share of all values, estimated within its bucket.
    private static double Percentile(List<LogNumberBucket> merged, long count, double share)
    {
        var rank = Math.Max(1, (long)Math.Ceiling(share * count));
        var seen = 0L;

        foreach (var bucket in merged)
        {
            seen += bucket.Records;

            if (seen >= rank)
            {
                return Estimate(bucket);
            }
        }

        return merged[^1].Most;
    }

    private static double Estimate(LogNumberBucket bucket)
    {
        if (bucket.Bucket == 0 || bucket.Least == bucket.Most)
        {
            return bucket.Least;
        }

        var steps = (Math.Abs(bucket.Bucket) - _offset + 0.5) / PerDoubling;
        var middle = Math.Pow(2, steps) * Math.Sign(bucket.Bucket);

        return Math.Clamp(middle, bucket.Least, bucket.Most);
    }
}
