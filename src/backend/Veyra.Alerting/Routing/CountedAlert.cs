namespace Veyra.Alerting.Routing;

/// <summary>
/// An alert of an incident that counts for a per incident channel (ADR 0065). A message about it that went to the
/// channel before the channel was told once per incident, as for an incident open during the upgrade to ADR 0064, told
/// the channel of the incident.
/// </summary>
/// <param name="ChannelId">The channel.</param>
/// <param name="AlertId">The alert.</param>
internal sealed record CountedAlert(Guid ChannelId, Guid AlertId);
