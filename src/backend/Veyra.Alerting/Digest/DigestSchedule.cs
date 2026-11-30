namespace Veyra.Alerting.Digest;

/// <summary>When the weekly digest is due (ADR 0037).</summary>
internal static class DigestSchedule
{
    /// <summary>
    /// How late a digest may still go out. Veyra down over the hour sends it when it is back the same day; a digest
    /// a day late is skipped, so a new installation, or one back after days, does not send an old week.
    /// </summary>
    public static readonly TimeSpan Grace = TimeSpan.FromDays(1);

    /// <summary>The week whose digest is due now, if one is.</summary>
    /// <param name="now">The current time.</param>
    /// <param name="options">The day, hour, and zone.</param>
    /// <returns>
    /// The week ending at the last scheduled time, or <see langword="null"/> when that is over a day ago.
    /// </returns>
    public static DigestWeek? Due(DateTimeOffset now, DigestOptions options)
    {
        ArgumentNullException.ThrowIfNull(options);

        var zone = options.Zone();
        var local = TimeZoneInfo.ConvertTime(now, zone).DateTime;
        var daysBack = ((int)local.DayOfWeek - (int)options.Day + 7) % 7;
        var end = local.Date.AddDays(-daysBack).AddHours(options.Hour);

        if (end > local)
        {
            end = end.AddDays(-7);
        }

        var to = Instant(end, zone);

        return now - to < Grace ? new DigestWeek(Instant(end.AddDays(-7), zone), to) : null;
    }

    // A local time as UTC. An hour that a daylight saving change skips counts as the first hour after it.
    private static DateTimeOffset Instant(DateTime local, TimeZoneInfo zone)
    {
        while (zone.IsInvalidTime(local))
        {
            local = local.AddMinutes(30);
        }

        return new DateTimeOffset(local, zone.GetUtcOffset(local)).ToUniversalTime();
    }
}
