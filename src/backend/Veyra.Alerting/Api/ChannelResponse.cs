using Veyra.Alerting.Notifications;

namespace Veyra.Alerting.Api;

/// <summary>
/// A notification channel as administrators see it. A webhook's URL is never included, only its start.
/// </summary>
/// <param name="Id">The channel's ID.</param>
/// <param name="Name">Its name.</param>
/// <param name="Kind">Webhook or email.</param>
/// <param name="Enabled">Whether it receives anything.</param>
/// <param name="SendCritical">Whether it hears of critical alerts.</param>
/// <param name="SendWarning">Whether it hears of warnings.</param>
/// <param name="SendResolved">Whether it hears that alerts it was told about resolved.</param>
/// <param name="WebhookUrlHint">The start of the webhook URL.</param>
/// <param name="EmailRecipients">The email addresses.</param>
/// <param name="CreatedAt">When it was added.</param>
/// <param name="UpdatedAt">When it was last changed.</param>
/// <param name="Activity">What it did over the last 14 days.</param>
/// <param name="SendDigest">Whether an email channel receives the weekly digest.</param>
/// <param name="Send">One message per incident, or every alert (ADR 0064).</param>
/// <param name="WaitCriticalMinutes">How long a message about a Critical waits before it is sent.</param>
/// <param name="WaitWarningMinutes">How long a message about a Warning waits before it is sent.</param>
/// <param name="RemindHours">How often a Critical incident nobody acknowledged is sent again; 0 for never.</param>
/// <param name="Audience">Who it is for: everyone, or one team (ADR 0065).</param>
/// <param name="TeamName">
/// The name of its team; <see langword="null"/> for everyone, and for a team that was deleted, which
/// <paramref name="Audience"/> still names.
/// </param>
/// <param name="Areas">The areas it hears, by name; empty for all.</param>
/// <param name="QuietHours">When it is quiet; <see langword="null"/> for never.</param>
public sealed record ChannelResponse(
    Guid Id,
    string Name,
    ChannelKind Kind,
    bool Enabled,
    bool SendCritical,
    bool SendWarning,
    bool SendResolved,
    string? WebhookUrlHint,
    IReadOnlyList<string>? EmailRecipients,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    ChannelActivityResponse Activity,
    bool SendDigest,
    ChannelSendMode Send,
    int WaitCriticalMinutes,
    int WaitWarningMinutes,
    int RemindHours,
    ChannelAudienceResponse Audience,
    string? TeamName,
    IReadOnlyList<string> Areas,
    QuietHoursResponse? QuietHours);
