namespace Veyra.Alerting.Routing;

/// <summary>
/// When a channel is quiet (ADR 0065): a Warning message waits until the quiet hours end; a Critical goes at once.
/// </summary>
/// <param name="From">When they begin, in local time.</param>
/// <param name="Until">
/// When they end, in local time; earlier than <paramref name="From"/> for hours over midnight.
/// </param>
/// <param name="TimeZone">
/// The IANA zone they are read in; <see langword="null"/> for a personal channel, which reads them in its owner's.
/// </param>
/// <param name="Weekends">Whether Saturday and Sunday are quiet all day too.</param>
public sealed record QuietHours(TimeOnly From, TimeOnly Until, string? TimeZone, bool Weekends);
