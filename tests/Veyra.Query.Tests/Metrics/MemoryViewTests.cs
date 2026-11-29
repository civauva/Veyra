using Veyra.Core.Activity;
using Veyra.Query.Metrics;

namespace Veyra.Query.Tests.Metrics;

/// <summary>
/// What a low-memory alert's page shows of the machine and SQL Server (VEY-106): free memory, how often Windows' flag
/// came on and for how long, SQL Server's memory, and its max server memory.
/// </summary>
public class MemoryViewTests
{
    private const double _gib = 1024d * 1024 * 1024;

    private static readonly DateTimeOffset _now = new(2026, 11, 29, 10, 30, 0, TimeSpan.Zero);

    private static readonly MetricWindow _window = MetricWindow.Covering(_now.AddMinutes(-60), _now, 60);

    private readonly SeriesBook _book = new(_window);

    [Fact]
    public void Picture_FlagThatComesAndGoes_CountsItsTimesAndLongestRun()
    {
        // On for one minute at 9:40, one at 9:55, and three in a row from 10:10: three times, five minutes, three at
        // most.
        var on = new[] { 10, 25, 40, 41, 42 }.Select(minute => _window.Starts[minute]).ToHashSet();
        _book.Levels("sqlserver.os.memory.low", start => on.Contains(start) ? 1 : 0);
        _book.Level("sqlserver.os.memory.total", 64 * _gib);
        _book.Levels("sqlserver.os.memory.free", start => start == _window.Starts[41] ? 11.5 * _gib : 12 * _gib);
        _book.Levels("sqlserver.memory.target", start => on.Contains(start) ? 3.9 * _gib : 13.6 * _gib);
        _book.Level("sqlserver.memory.committed", 4 * _gib);

        var picture = MemoryView.Picture(_book.Data, [Setting("max server memory (MB)", "2147483647")]);

        Assert.Equal((3, 5, 3), (picture.FlagTimes, picture.FlagMinutes, picture.LongestMinutes));
        Assert.Equal(
            (64 * _gib, 12 * _gib, 11.5 * _gib),
            (picture.MachineBytes, picture.FreeBytes, picture.FreeLowestBytes));
        Assert.Equal(
            (13.6 * _gib, 3.9 * _gib, 4 * _gib),
            (picture.TargetBytes, picture.TargetLowestBytes, picture.CommittedBytes));
        Assert.Equal(2147483647, picture.MaxServerMemoryMegabytes);
    }

    [Fact]
    public void Picture_NothingSent_HasNoFiguresAndNoMinutes()
    {
        var picture = MemoryView.Picture(_book.Data, []);

        Assert.Equal((0, 0, 0), (picture.FlagTimes, picture.FlagMinutes, picture.LongestMinutes));
        Assert.Null(picture.MachineBytes);
        Assert.Null(picture.MaxServerMemoryMegabytes);
    }

    private static ActivityRecord Setting(string item, string value) => new(
        "microsoft.sql_server sql-prod-01",
        "production",
        _now.AddHours(-10),
        "sqlserver.snapshot",
        $"setting|{item}",
        new Dictionary<string, string> { ["row_type"] = "setting", ["item"] = item },
        value);
}
