using Veyra.Core.Time;

namespace Veyra.Alerting.Digest;

/// <summary>
/// Settings of the weekly digest (VEY-101, ADR 0037), bound from <c>Veyra:Alerting:Digest</c>. Who receives it is
/// set on each email channel; these say when it goes out and what it holds.
/// </summary>
public sealed class DigestOptions
{
    /// <summary>The name of the zone that <see cref="Day"/> and <see cref="Hour"/> are read in.</summary>
    public const string Utc = "UTC";

    /// <summary>The day of the week it goes out. Defaults to Monday, so the week ahead starts with it.</summary>
    public DayOfWeek Day { get; set; } = DayOfWeek.Monday;

    /// <summary>The hour it goes out, from 0 to 23, in <see cref="TimeZone"/>. Defaults to 8.</summary>
    public int Hour { get; set; } = 8;

    /// <summary>The IANA time zone of the day and the hour, such as <c>Europe/Berlin</c>. Defaults to UTC.</summary>
    public string TimeZone { get; set; } = Utc;

    /// <summary>Whether it counts the alerts raised and resolved, and names the longest open.</summary>
    public bool Alerts { get; set; } = true;

    /// <summary>Whether it counts the issues that began or came back, and names the busiest (VEY-123).</summary>
    public bool Issues { get; set; } = true;

    /// <summary>Whether it names the slowest services and the N+1s that began or came back (VEY-123).</summary>
    public bool Speed { get; set; } = true;

    /// <summary>Whether it names the disks filling and the databases with an old backup (VEY-123).</summary>
    public bool Infrastructure { get; set; } = true;

    /// <summary>Whether it counts each job's runs and failures.</summary>
    public bool Jobs { get; set; } = true;

    /// <summary>Whether it says how much Veyra keeps and received.</summary>
    public bool Usage { get; set; } = true;

    /// <summary>The zone of <see cref="TimeZone"/>; UTC for a name that is not one.</summary>
    /// <returns>The zone.</returns>
    public TimeZoneInfo Zone() =>
        TimeZone != Utc && TimeZones.TryFind(TimeZone, out var zone) ? zone : TimeZoneInfo.Utc;

    /// <summary>Whether <see cref="TimeZone"/> names a zone.</summary>
    /// <returns><see langword="true"/> for UTC or a known IANA name.</returns>
    public bool HasKnownZone() => TimeZone == Utc || TimeZones.TryFind(TimeZone, out _);
}
