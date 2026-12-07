namespace Veyra.Alerting.Notifications;

/// <summary>A channel's deliveries on one UTC day.</summary>
/// <param name="Day">The day.</param>
/// <param name="Sent">Messages the channel accepted.</param>
/// <param name="Failed">Tries that failed.</param>
/// <param name="Skipped">
/// Messages due that day that were not sent because nothing needed them any more (ADR 0064).
/// </param>
public sealed record DayActivity(DateOnly Day, int Sent, int Failed, int Skipped = 0);
