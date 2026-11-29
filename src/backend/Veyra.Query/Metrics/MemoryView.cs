using System.Globalization;
using Veyra.Core.Activity;
using Veyra.Core.Metrics.Health;

namespace Veyra.Query.Metrics;

/// <summary>
/// Turns a SQL Server's memory figures and its configuration snapshot into what a low-memory alert's page shows
/// (VEY-106). Pure; tested without a database.
/// </summary>
internal static class MemoryView
{
    /// <summary>The metrics the picture reads.</summary>
    public static readonly IReadOnlyList<string> Names =
    [
        _flag,
        "sqlserver.os.memory.total",
        "sqlserver.os.memory.free",
        "sqlserver.memory.target",
        "sqlserver.memory.committed",
    ];

    /// <summary>The configuration snapshot's key of the max server memory setting.</summary>
    public const string MaxServerMemoryKey = "setting|max server memory (MB)";

    private const string _flag = "sqlserver.os.memory.low";

    /// <summary>Builds the picture of a period.</summary>
    /// <param name="data">The server's memory series over the period, in one-minute buckets.</param>
    /// <param name="snapshots">Its configuration snapshots of max server memory, any order.</param>
    /// <returns>The picture.</returns>
    public static MemoryPicture Picture(SeriesData data, IReadOnlyList<ActivityRecord> snapshots)
    {
        ArgumentNullException.ThrowIfNull(data);
        ArgumentNullException.ThrowIfNull(snapshots);

        Dictionary<DateTimeOffset, double> Levels(string name) =>
            data.Levels(data.Named(name))
                .Where(pair => pair.Key >= data.Window.Start)
                .ToDictionary(pair => pair.Key, pair => pair.Value);

        double? Latest(string name) => data.Latest(Levels(name));

        double? Lowest(string name) => Levels(name) is { Count: > 0 } levels ? levels.Values.Min() : null;

        // Each minute the flag was on, and the runs of minutes in a row.
        var flag = Levels(_flag);
        var (minutes, times, longest, run) = (0, 0, 0, 0);

        foreach (var start in data.Window.Starts)
        {
            if (flag.TryGetValue(start, out var on) && on >= 1)
            {
                minutes++;
                run++;
                times += run == 1 ? 1 : 0;
                longest = Math.Max(longest, run);
            }
            else
            {
                run = 0;
            }
        }

        var max = snapshots
            .Where(record => record.Key == MaxServerMemoryKey)
            .MaxBy(record => record.SampledAt)?.Body;

        return new MemoryPicture(
            Latest("sqlserver.os.memory.total"),
            Latest("sqlserver.os.memory.free"),
            Lowest("sqlserver.os.memory.free"),
            Latest("sqlserver.memory.target"),
            Lowest("sqlserver.memory.target"),
            Latest("sqlserver.memory.committed"),
            minutes,
            times,
            longest,
            double.TryParse(max, NumberStyles.Float, CultureInfo.InvariantCulture, out var megabytes)
                ? megabytes
                : null);
    }
}
