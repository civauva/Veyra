namespace Veyra.Alerting.Notifications;

/// <summary>How a channel is told (ADR 0064). The numbers are stored in <c>alerting.channel.send_mode</c>.</summary>
public enum ChannelSendMode
{
    /// <summary>
    /// One message per incident, then only what changes it: worse, a reminder, acknowledged, resolved. For people, who
    /// should hear of one stalled database once, not of every alert it caused.
    /// </summary>
    Incident = 1,

    /// <summary>
    /// A message per alert event, as before ADR 0064, for receivers that parse alert documents.
    /// </summary>
    Alert = 2,
}
