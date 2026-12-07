namespace Veyra.Alerting.Notifications;

/// <summary>
/// One message to one channel, from <c>alerting.delivery</c>: about an alert event, or about an incident (ADR 0064).
/// </summary>
/// <param name="Id">The delivery's ID.</param>
/// <param name="EventId">The alert event it reports; <see langword="null"/> for a message about an incident.</param>
/// <param name="ChannelId">The channel it goes to.</param>
/// <param name="ChannelName">The channel's name.</param>
/// <param name="ChannelKind">Webhook or email.</param>
/// <param name="State">Pending, sent, failed for good, or skipped.</param>
/// <param name="Attempts">How many tries were made.</param>
/// <param name="NextAttemptAt">
/// When the next try is due, while pending; for a skipped message, when it was due or skipped.
/// </param>
/// <param name="LastAttemptAt">When the last try ended.</param>
/// <param name="LastStatus">The HTTP status of the last webhook try, if there was a response.</param>
/// <param name="LastError">Why the last try failed.</param>
/// <param name="SentAt">When the channel accepted it.</param>
/// <param name="Notice">What a message about an incident tells; <see langword="null"/> for an alert event.</param>
/// <param name="SkipReason">Why a skipped message was not sent, so a person can see why nothing came.</param>
internal sealed record Delivery(
    long Id,
    long? EventId,
    Guid ChannelId,
    string ChannelName,
    ChannelKind ChannelKind,
    DeliveryState State,
    int Attempts,
    DateTimeOffset NextAttemptAt,
    DateTimeOffset? LastAttemptAt,
    int? LastStatus,
    string? LastError,
    DateTimeOffset? SentAt,
    IncidentNotice? Notice = null,
    string? SkipReason = null);
