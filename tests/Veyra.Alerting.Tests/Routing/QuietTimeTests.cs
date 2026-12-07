using Veyra.Alerting.Routing;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Tests.Routing;

/// <summary>When a message may go, given a channel's quiet hours (ADR 0065).</summary>
public class QuietTimeTests
{
    private static readonly TimeZoneInfo _berlin = TimeZoneInfo.FindSystemTimeZoneById("Europe/Berlin");

    private static readonly QuietHours _nights = new(new TimeOnly(22, 0), new TimeOnly(7, 0), "Europe/Berlin", false);

    [Fact]
    public void MayGoAt_NoQuietHours_IsWhenDue()
    {
        var due = Utc(2026, 12, 7, 23, 0);

        Assert.Equal(due, QuietTime.MayGoAt(due, AlertSeverity.Warning, null, _berlin));
    }

    [Fact]
    public void MayGoAt_CriticalAtNight_GoesAtOnce()
    {
        var due = Utc(2026, 12, 7, 23, 0);

        Assert.Equal(due, QuietTime.MayGoAt(due, AlertSeverity.Critical, _nights, _berlin));
    }

    [Fact]
    public void MayGoAt_WarningInTheEvening_WaitsForTheMorningInTheChannelsZone()
    {
        // 23:00 in Berlin, in winter, is 22:00 UTC; the quiet ends at 07:00 Berlin, 06:00 UTC.
        var due = Utc(2026, 12, 7, 22, 0);

        Assert.Equal(Utc(2026, 12, 8, 6, 0), QuietTime.MayGoAt(due, AlertSeverity.Warning, _nights, _berlin));
    }

    [Fact]
    public void MayGoAt_WarningAfterMidnight_WaitsUntilTheSameMorning()
    {
        var due = Utc(2026, 12, 8, 2, 0);

        Assert.Equal(Utc(2026, 12, 8, 6, 0), QuietTime.MayGoAt(due, AlertSeverity.Warning, _nights, _berlin));
    }

    [Fact]
    public void MayGoAt_WarningInTheDay_GoesWhenDue()
    {
        var due = Utc(2026, 12, 8, 11, 0);

        Assert.Equal(due, QuietTime.MayGoAt(due, AlertSeverity.Warning, _nights, _berlin));
    }

    [Fact]
    public void MayGoAt_QuietHoursWithinADay_WaitUntilTheyEnd()
    {
        var lunch = new QuietHours(new TimeOnly(12, 0), new TimeOnly(14, 0), "UTC", false);

        Assert.Equal(
            Utc(2026, 12, 8, 14, 0),
            QuietTime.MayGoAt(Utc(2026, 12, 8, 13, 0), AlertSeverity.Warning, lunch, TimeZoneInfo.Utc));
        Assert.Equal(
            Utc(2026, 12, 8, 14, 0),
            QuietTime.MayGoAt(Utc(2026, 12, 8, 14, 0), AlertSeverity.Warning, lunch, TimeZoneInfo.Utc));
    }

    [Fact]
    public void MayGoAt_WarningOnASaturdayWithQuietWeekends_WaitsForMondayMorning()
    {
        var weekends = _nights with { Weekends = true };

        // Saturday 12 December, noon in Berlin; Monday 14 December, 07:00 in Berlin.
        Assert.Equal(
            Utc(2026, 12, 14, 6, 0),
            QuietTime.MayGoAt(Utc(2026, 12, 12, 11, 0), AlertSeverity.Warning, weekends, _berlin));
    }

    [Fact]
    public void MayGoAt_WarningOnFridayNightWithQuietWeekends_WaitsForMondayMorning()
    {
        var weekends = _nights with { Weekends = true };

        Assert.Equal(
            Utc(2026, 12, 14, 6, 0),
            QuietTime.MayGoAt(Utc(2026, 12, 11, 22, 0), AlertSeverity.Warning, weekends, _berlin));
    }

    [Fact]
    public void MayGoAt_WarningOnASaturdayWithoutQuietWeekends_GoesWhenDue()
    {
        var due = Utc(2026, 12, 12, 11, 0);

        Assert.Equal(due, QuietTime.MayGoAt(due, AlertSeverity.Warning, _nights, _berlin));
    }

    [Fact]
    public void MayGoAt_QuietHoursEndInTheHourTheClocksSkip_GoesWhenTheDayGoesOn()
    {
        // On 28 March 2027 Berlin's clocks go from 02:00 to 03:00, so 02:30 never comes; 03:00 CEST is 01:00 UTC.
        var quiet = new QuietHours(new TimeOnly(1, 0), new TimeOnly(2, 30), "Europe/Berlin", false);

        Assert.Equal(
            Utc(2027, 3, 28, 1, 0),
            QuietTime.MayGoAt(Utc(2027, 3, 28, 0, 30), AlertSeverity.Warning, quiet, _berlin));
    }

    [Fact]
    public void MayGoAt_QuietHoursEndInTheHourTheClocksRepeat_GoesTheFirstTime()
    {
        // On 25 October 2026 Berlin's clocks go from 03:00 back to 02:00; 02:30 comes first at 00:30 UTC.
        var quiet = new QuietHours(new TimeOnly(22, 0), new TimeOnly(2, 30), "Europe/Berlin", false);

        Assert.Equal(
            Utc(2026, 10, 25, 0, 30),
            QuietTime.MayGoAt(Utc(2026, 10, 24, 21, 0), AlertSeverity.Warning, quiet, _berlin));
    }

    [Fact]
    public void MayGoAt_OtherZone_ReadsTheHoursThere()
    {
        var newYork = TimeZoneInfo.FindSystemTimeZoneById("America/New_York");
        var quiet = _nights with { TimeZone = "America/New_York" };

        // 03:00 UTC on 8 December is 22:00 in New York on the 7th; 07:00 there is 12:00 UTC.
        Assert.Equal(
            Utc(2026, 12, 8, 12, 0),
            QuietTime.MayGoAt(Utc(2026, 12, 8, 3, 0), AlertSeverity.Warning, quiet, newYork));
    }

    [Fact]
    public void MayGoAt_FromEqualsUntil_IsNeverQuiet()
    {
        var none = new QuietHours(new TimeOnly(7, 0), new TimeOnly(7, 0), "UTC", false);
        var due = Utc(2026, 12, 8, 7, 0);

        Assert.Equal(due, QuietTime.MayGoAt(due, AlertSeverity.Warning, none, TimeZoneInfo.Utc));
    }

    private static DateTimeOffset Utc(int year, int month, int day, int hour, int minute) =>
        new(year, month, day, hour, minute, 0, TimeSpan.Zero);
}
