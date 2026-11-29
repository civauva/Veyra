using Veyra.Query.Metrics;
using Veyra.Query.Server;
using Veyra.Query.Tests.Metrics;

namespace Veyra.Query.Tests.Server;

/// <summary>A database server's Server tab, built from the metrics of its range.</summary>
public class ServerViewTests
{
    private static readonly DateTimeOffset _now = new(2026, 11, 29, 7, 32, 21, TimeSpan.Zero);

    private static readonly MetricWindow _window = MetricWindow.Of("1h", _now);

    private readonly SeriesBook _data = new(_window);
    private readonly SeriesBook _recent = new(MetricWindow.Covering(_now.AddMinutes(-15), _now, 15));
    private readonly SeriesBook _month = new(MetricWindow.Covering(_now.AddDays(-28), _now, 28));

    [Fact]
    public void Build_WaitsWithANewestMinuteOfOneSample_CountTheSecondsWaited()
    {
        // One second waited each second, so 60 a bucket. The newest bucket's last point came 45 seconds after the
        // bucket before's, not 60: a rate times the bucket's width made its 60 seconds 80 (VEY-103).
        var series = _data.Total("sqlserver.os.wait.duration", _ => 1, ("wait.type", "LCK_M_U"));
        _data.LastPointAt(series, TimeSpan.FromSeconds(15));

        var view = ServerViewBuilder.Build(_data.Data, _recent.Data, _month.Data, _now, system: false);

        Assert.Equal(_window.Starts.Count * 60d, Assert.Single(view.Waits).Seconds, 6);
    }
}
