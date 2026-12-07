namespace Veyra.Alerting.Api;

/// <summary>
/// A person's quiet hours (ADR 0065), read in their account's time zone, or UTC when it names none: a Warning waits
/// until they end; a Critical goes at once.
/// </summary>
/// <param name="From">When they begin, as <c>HH:mm</c>.</param>
/// <param name="Until">When they end, as <c>HH:mm</c>; earlier than <paramref name="From"/> for a quiet night.</param>
/// <param name="Weekends">Whether Saturday and Sunday are quiet all day too.</param>
public sealed record PersonalQuietHours(string From, string Until, bool Weekends);
