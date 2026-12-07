namespace Veyra.Alerting.Api;

/// <summary>
/// When a channel is quiet (ADR 0065): a Warning waits until the quiet ends; a Critical goes at once.
/// </summary>
/// <param name="From">When the quiet begins, local time, as <c>HH:mm</c>.</param>
/// <param name="Until">When it ends, as <c>HH:mm</c>; earlier than <paramref name="From"/> for a quiet night.</param>
/// <param name="TimeZone">The IANA zone the times are read in, such as <c>Europe/Berlin</c>.</param>
/// <param name="Weekends">Whether Saturday and Sunday are quiet all day too.</param>
public sealed record QuietHoursResponse(string From, string Until, string TimeZone, bool Weekends);
