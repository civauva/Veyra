namespace Veyra.Alerting.Notifications;

/// <summary>The notifications still to be sent (ADR 0045).</summary>
/// <param name="Pending">Deliveries not tried yet.</param>
/// <param name="Retrying">Deliveries that failed and will be tried again.</param>
internal sealed record DeliveryBacklog(long Pending, long Retrying);
