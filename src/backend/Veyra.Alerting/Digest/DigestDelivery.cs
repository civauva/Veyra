using Veyra.Alerting.Notifications;

namespace Veyra.Alerting.Digest;

/// <summary>One weekly digest to one channel, from <c>alerting.digest_delivery</c>.</summary>
/// <param name="Id">The delivery's ID.</param>
/// <param name="WeekEnd">The end of the digest's week, which identifies it.</param>
/// <param name="ChannelId">The channel it goes to.</param>
/// <param name="ChannelName">The channel's name.</param>
/// <param name="State">Pending, sent, or failed for good.</param>
/// <param name="Attempts">How many tries were made.</param>
/// <param name="NextAttemptAt">When the next try is due, while pending.</param>
/// <param name="LastError">Why the last try failed.</param>
/// <param name="SentAt">When the email server accepted it.</param>
internal sealed record DigestDelivery(
    long Id,
    DateTimeOffset WeekEnd,
    Guid ChannelId,
    string ChannelName,
    DeliveryState State,
    int Attempts,
    DateTimeOffset NextAttemptAt,
    string? LastError,
    DateTimeOffset? SentAt);
