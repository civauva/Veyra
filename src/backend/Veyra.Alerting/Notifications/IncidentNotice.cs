namespace Veyra.Alerting.Notifications;

/// <summary>
/// What a message about an incident tells a channel set to one message per incident (ADR 0064). The numbers are stored
/// in <c>alerting.delivery.notice</c>.
/// </summary>
public enum IncidentNotice
{
    /// <summary>The incident opened at a level the channel takes; the first the channel hears of it.</summary>
    Opened = 1,

    /// <summary>The incident became Critical after the channel heard that it opened.</summary>
    Worsened = 2,

    /// <summary>The incident is still Critical and nobody acknowledged it.</summary>
    Reminder = 3,

    /// <summary>Someone took the incident, so the others need not.</summary>
    Acknowledged = 4,

    /// <summary>The incident resolved.</summary>
    Resolved = 5,
}
