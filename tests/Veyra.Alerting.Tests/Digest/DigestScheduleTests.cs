using Veyra.Alerting.Digest;

namespace Veyra.Alerting.Tests.Digest;

/// <summary>When the weekly digest is due, and which week it covers (VEY-101, ADR 0037).</summary>
public class DigestScheduleTests
{
    [Fact]
    public void Due_JustAfterTheHour_IsTheWeekEndingThen()
    {
        var options = new DigestOptions { Day = DayOfWeek.Monday, Hour = 8, TimeZone = "UTC" };

        var week = DigestSchedule.Due(At(2026, 11, 30, 8, 5), options);

        Assert.Equal(new DigestWeek(At(2026, 11, 23, 8, 0), At(2026, 11, 30, 8, 0)), week);
    }

    [Fact]
    public void Due_BeforeTheHourOnTheDay_IsNotYetDue()
    {
        var options = new DigestOptions { Day = DayOfWeek.Monday, Hour = 8, TimeZone = "UTC" };

        Assert.Null(DigestSchedule.Due(At(2026, 11, 30, 7, 59), options));
    }

    [Fact]
    public void Due_MoreThanADayLate_IsSkipped()
    {
        var options = new DigestOptions { Day = DayOfWeek.Monday, Hour = 8, TimeZone = "UTC" };

        Assert.NotNull(DigestSchedule.Due(At(2026, 12, 1, 7, 59), options));
        Assert.Null(DigestSchedule.Due(At(2026, 12, 2, 12, 0), options));
    }

    [Fact]
    public void Due_InAnotherTimeZone_UsesItsHour()
    {
        var options = new DigestOptions { Day = DayOfWeek.Monday, Hour = 8, TimeZone = "Europe/Berlin" };

        // 08:00 in Berlin is 07:00 UTC in November.
        var week = DigestSchedule.Due(At(2026, 11, 30, 7, 30), options);

        Assert.Equal(At(2026, 11, 30, 7, 0), week?.To);
    }

    private static DateTimeOffset At(int year, int month, int day, int hour, int minute) =>
        new(year, month, day, hour, minute, 0, TimeSpan.Zero);
}
