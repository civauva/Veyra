namespace Veyra.Agents.Integrations;

/// <summary>
/// The period the integration page's figures cover (ADR 0022): a named range ending now, or <c>from</c> and
/// <c>to</c>, refused past 31 days, as every other screen reads it. Its line has at most 60 buckets of the period
/// asked for.
/// </summary>
/// <remarks>
/// The buckets are the steps the charts use (ADR 0015): minutes up to six hours, whole hours beyond, each starting on a
/// multiple of its width, so the read takes whole 5-minute and hourly rollup rows instead of every point (VEY-175).
/// The first bucket may therefore start a little before the period asked for.
/// </remarks>
/// <param name="From">The start of the first bucket, inclusive.</param>
/// <param name="To">The end, exclusive.</param>
/// <param name="Bucket">The width of each point of a module's line.</param>
internal sealed record IntegrationWindow(DateTimeOffset From, DateTimeOffset To, TimeSpan Bucket)
{
    /// <summary>The longest period one request may cover.</summary>
    public static readonly TimeSpan MaxLength = TimeSpan.FromDays(31);

    /// <summary>The problem a refused period answers with.</summary>
    public const string Refusal = "The time window must be positive and at most 31 days.";

    // The most points of a module's line over the period asked for.
    private const int _points = 60;

    // The longest period whose buckets are minutes; longer periods have buckets of whole hours, read from the hourly
    // rollups.
    private static readonly TimeSpan _minutesUpTo = TimeSpan.FromHours(6);

    // The steps of periods up to six hours, and of longer ones. Each is a whole number of the rollup it reads.
    private static readonly TimeSpan[] _minuteSteps =
    [
        TimeSpan.FromMinutes(1),
        TimeSpan.FromMinutes(5),
        TimeSpan.FromMinutes(15),
        TimeSpan.FromMinutes(30),
    ];

    private static readonly TimeSpan[] _hourSteps =
    [
        TimeSpan.FromHours(1),
        TimeSpan.FromHours(3),
        TimeSpan.FromHours(6),
        TimeSpan.FromHours(12),
        TimeSpan.FromHours(24),
    ];

    private static readonly Dictionary<string, TimeSpan> _ranges = new(StringComparer.Ordinal)
    {
        ["15m"] = TimeSpan.FromMinutes(15),
        ["1h"] = TimeSpan.FromHours(1),
        ["6h"] = TimeSpan.FromHours(6),
        ["24h"] = TimeSpan.FromHours(24),
        ["7d"] = TimeSpan.FromDays(7),
        ["30d"] = TimeSpan.FromDays(30),
    };

    /// <summary>The number of points of a module's line.</summary>
    public int Points => (int)Math.Ceiling((To - From) / Bucket);

    /// <summary>Works out the period.</summary>
    /// <param name="range">A named range, such as <c>6h</c>; anything else means <c>6h</c>.</param>
    /// <param name="from">The start, instead of a range.</param>
    /// <param name="to">The end; now when left out.</param>
    /// <param name="now">The current time.</param>
    /// <returns>The window, or <see langword="null"/> when it is not positive or longer than 31 days.</returns>
    public static IntegrationWindow? Resolve(
        string? range,
        DateTimeOffset? from,
        DateTimeOffset? to,
        DateTimeOffset now)
    {
        var length = range is not null && _ranges.TryGetValue(range, out var named) ? named : _ranges["6h"];
        var end = to ?? now;
        var start = from ?? end - length;

        if (start >= end || end - start > MaxLength)
        {
            return null;
        }

        var period = end - start;
        var steps = period <= _minutesUpTo ? _minuteSteps : _hourSteps;
        var bucket = steps.FirstOrDefault(step => period / step <= _points, steps[^1]);

        return new IntegrationWindow(Floor(start, bucket), end, bucket);
    }

    // The start of the bucket that holds the time. Every step divides a day, so buckets fall on the rollups'
    // boundaries.
    private static DateTimeOffset Floor(DateTimeOffset time, TimeSpan width) =>
        new(time.UtcTicks - (time.UtcTicks % width.Ticks), TimeSpan.Zero);
}
