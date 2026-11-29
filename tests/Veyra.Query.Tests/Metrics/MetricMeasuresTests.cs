using Veyra.Query.Metrics;

namespace Veyra.Query.Tests.Metrics;

/// <summary>The catalog measures a server's recent data gives the rules (ADR 0020).</summary>
public class MetricMeasuresTests
{
    private static readonly DateTimeOffset _now = new(2026, 11, 29, 10, 29, 10, TimeSpan.Zero);

    private static readonly MetricWindow _window = MetricWindow.Covering(_now.AddMinutes(-15), _now, 15);

    private readonly SeriesBook _recent = new(_window);

    [Fact]
    public void Of_WholeServerMeasure_CarriesItsMinutesOldestFirst()
    {
        // The low-memory flag came on in the newest minute only, so a rule that waits for it to hold can tell
        // (VEY-106).
        var newest = _window.Starts[^1];
        _recent.Levels("sqlserver.os.memory.low", start => start == newest ? 1 : 0);

        var measure = MetricMeasures.Of(_recent.Data, SeriesBook.Server, "production")
            .Single(one => one.Measure == "os-memory-low");

        Assert.Equal(1, measure.Value);
        Assert.Equal(_window.Starts.Count, measure.Minutes.Count);
        Assert.Equal(1, measure.Minutes[^1]);
        Assert.All(measure.Minutes.SkipLast(1), minute => Assert.Equal(0, minute));
    }
}
