using Veyra.Alerting.Notifications;

namespace Veyra.Alerting.Api;

/// <summary>One message to one channel: about an alert event, or about an incident (ADR 0064).</summary>
/// <param name="ChannelId">The channel's ID.</param>
/// <param name="ChannelName">The channel's name.</param>
/// <param name="ChannelKind">Webhook or email.</param>
/// <param name="State">Pending, sent, failed for good, or skipped.</param>
/// <param name="Attempts">How many tries were made.</param>
/// <param name="LastAttemptAt">When the last try ended.</param>
/// <param name="LastStatus">The HTTP status of the last webhook try, if there was a response.</param>
/// <param name="LastError">Why the last try failed.</param>
/// <param name="NextAttemptAt">
/// When the next try is due, while pending: after the channel's wait, then each retry. For a skipped message, when it
/// was due, so a person can see that it resolved before then.
/// </param>
/// <param name="SentAt">When the channel accepted it.</param>
/// <param name="Notice">What a message about an incident tells; <see langword="null"/> for an alert event.</param>
/// <param name="SkipReason">
/// Why a skipped message was not sent: <c>resolved within the wait</c>, <c>acknowledged</c>, or <c>resolved</c>.
/// </param>
public sealed record DeliveryResponse(
    Guid ChannelId,
    string ChannelName,
    ChannelKind ChannelKind,
    DeliveryState State,
    int Attempts,
    DateTimeOffset? LastAttemptAt,
    int? LastStatus,
    string? LastError,
    DateTimeOffset? NextAttemptAt,
    DateTimeOffset? SentAt,
    IncidentNotice? Notice = null,
    string? SkipReason = null);
