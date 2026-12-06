using Veyra.Core.Time;

namespace Veyra.Core.Tests.Time;

public class TimeZonesTests
{
    [Theory]
    [InlineData("Europe/Berlin")]
    [InlineData("America/New_York")]
    [InlineData("UTC")]
    public void TryFind_IanaName_FindsTheZone(string name)
    {
        Assert.True(TimeZones.TryFind(name, out var zone));
        Assert.NotNull(zone);
    }

    [Theory]
    [InlineData("Mars/Olympus_Mons")]
    [InlineData("")]
    [InlineData("W. Europe Standard Time")]
    public void TryFind_UnknownOrWindowsName_FindsNothing(string name)
    {
        Assert.False(TimeZones.TryFind(name, out _));
    }

    [Fact]
    public void LocalMidnight_DaysBack_IsMidnightInTheZoneAsAnInstant()
    {
        var zone = TimeZoneInfo.FindSystemTimeZoneById("Europe/Berlin");
        var now = new DateTimeOffset(2026, 11, 3, 7, 34, 0, TimeSpan.Zero);

        var start = TimeZones.LocalMidnight(now, zone, daysBack: 2);

        Assert.Equal(new DateTimeOffset(2026, 10, 31, 23, 0, 0, TimeSpan.Zero), start);
    }

    [Fact]
    public void LocalMidnight_AmbiguousMidnight_StartsAtItsFirstOccurrenceAsLocalDaySays()
    {
        // The Azores turn the clocks back from 01:00 to 00:00 on 25 October 2026, so that midnight comes twice: first
        // at 00:00 UTC (summer time, UTC+0), then at 01:00 UTC (UTC-1). The day starts at the first.
        var zone = TimeZoneInfo.FindSystemTimeZoneById("Atlantic/Azores");
        var now = new DateTimeOffset(2026, 10, 25, 12, 0, 0, TimeSpan.Zero);
        var between = new DateTimeOffset(2026, 10, 25, 0, 30, 0, TimeSpan.Zero);

        var start = TimeZones.LocalMidnight(now, zone, daysBack: 0);

        Assert.Equal(new DateTimeOffset(2026, 10, 25, 0, 0, 0, TimeSpan.Zero), start);
        Assert.Equal(new DateOnly(2026, 10, 25), TimeZones.LocalDay(between, zone));
        Assert.Equal(new DateOnly(2026, 10, 24), TimeZones.LocalDay(start.AddTicks(-1), zone));
    }
}
