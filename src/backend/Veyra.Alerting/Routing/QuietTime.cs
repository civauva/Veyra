using Veyra.Core.Alerts;

namespace Veyra.Alerting.Routing;

/// <summary>
/// When a message may go, given a channel's quiet hours (ADR 0065). Pure: the zone is passed in, so the rules can be
/// tested across zones, daylight saving changes, and weekends.
/// </summary>
internal static class QuietTime
{
    // Enough for a weekend that ends in a night that ends in a skipped hour.
    private const int _maxSteps = 8;

    /// <summary>
    /// The time a message due at <paramref name="due"/> may go: at once for a Critical and its reminders, which must
    /// reach someone at night; otherwise the first moment at or after it that is not quiet.
    /// </summary>
    /// <param name="due">When it is due, after the channel's wait.</param>
    /// <param name="level">The level of what it says, for the channel.</param>
    /// <param name="quiet">The channel's quiet hours, or <see langword="null"/> for none.</param>
    /// <param name="zone">The zone the quiet hours are read in.</param>
    /// <returns>When it may go.</returns>
    public static DateTimeOffset MayGoAt(
        DateTimeOffset due,
        AlertSeverity level,
        QuietHours? quiet,
        TimeZoneInfo zone)
    {
        ArgumentNullException.ThrowIfNull(zone);

        if (quiet is null || level >= AlertSeverity.Critical)
        {
            return due;
        }

        var at = due;

        for (var step = 0; step < _maxSteps; step++)
        {
            var local = TimeZoneInfo.ConvertTime(at, zone).DateTime;

            if (EndOfQuiet(local, quiet) is not { } end)
            {
                return at;
            }

            var next = Instant(end, zone);

            // Never step back: a quiet end that maps to an earlier instant would loop.
            if (next <= at)
            {
                return at;
            }

            at = next;
        }

        return at;
    }

    // The local time the quiet that holds at this local time ends, or null when it is not quiet then.
    private static DateTime? EndOfQuiet(DateTime local, QuietHours quiet)
    {
        if (quiet.Weekends && local.DayOfWeek is DayOfWeek.Saturday or DayOfWeek.Sunday)
        {
            var days = local.DayOfWeek == DayOfWeek.Saturday ? 2 : 1;

            return local.Date.AddDays(days);
        }

        var time = TimeOnly.FromDateTime(local);
        var (from, until) = (quiet.From, quiet.Until);

        if (from < until)
        {
            return time >= from && time < until ? local.Date + until.ToTimeSpan() : null;
        }

        if (from > until)
        {
            if (time >= from)
            {
                return local.Date.AddDays(1) + until.ToTimeSpan();
            }

            return time < until ? local.Date + until.ToTimeSpan() : null;
        }

        // From and until alike would be quiet for no time, or all the time; neither is what anyone asked for.
        return null;
    }

    // The instant a local time stands for. A time the clocks skip is the moment the day goes on; a time they repeat is
    // its first coming, when the quiet first ends.
    private static DateTimeOffset Instant(DateTime local, TimeZoneInfo zone)
    {
        local = DateTime.SpecifyKind(local, DateTimeKind.Unspecified);

        if (zone.IsInvalidTime(local))
        {
            // Gaps are whole minutes, so the first valid minute after the time is the end of the gap.
            var after = local;

            while (zone.IsInvalidTime(after))
            {
                after = after.AddMinutes(1);
            }

            return new DateTimeOffset(after, zone.GetUtcOffset(after));
        }

        if (zone.IsAmbiguousTime(local))
        {
            var largest = zone.GetAmbiguousTimeOffsets(local).Max();

            return new DateTimeOffset(local, largest);
        }

        return new DateTimeOffset(local, zone.GetUtcOffset(local));
    }
}
