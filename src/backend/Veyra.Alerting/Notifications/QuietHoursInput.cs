namespace Veyra.Alerting.Notifications;

/// <summary>
/// When a channel is quiet, as it is entered (ADR 0065): a Warning waits until the quiet ends; a Critical goes at once.
/// </summary>
/// <param name="From">When the quiet begins, local time, as <c>HH:mm</c>.</param>
/// <param name="Until">When it ends, as <c>HH:mm</c>; earlier than <paramref name="From"/> for a quiet night.</param>
/// <param name="TimeZone">
/// The IANA zone the times are read in, such as <c>Europe/Berlin</c>. Required for a shared channel; ignored for a
/// person's own, which uses their account's zone.
/// </param>
/// <param name="Weekends">Whether Saturday and Sunday are quiet all day too.</param>
public sealed record QuietHoursInput(string From, string Until, string? TimeZone, bool Weekends);
