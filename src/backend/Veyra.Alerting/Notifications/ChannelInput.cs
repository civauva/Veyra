namespace Veyra.Alerting.Notifications;

/// <summary>A channel as an administrator enters it, to create one, change one, or test one before saving.</summary>
/// <param name="Name">The name people know it by, for example <c>#ops-alerts</c>. Unique, ignoring case.</param>
/// <param name="Kind">Webhook or email.</param>
/// <param name="Enabled">Whether it receives anything.</param>
/// <param name="SendCritical">Whether it hears of alerts that open as, or rise to, critical.</param>
/// <param name="SendWarning">Whether it hears of alerts that open as warning.</param>
/// <param name="SendResolved">Whether it hears that an alert it was told about has resolved.</param>
/// <param name="WebhookUrl">
/// For a webhook: the URL. When changing a webhook, leave it out to keep the stored one.
/// </param>
/// <param name="EmailRecipients">For email: the addresses, at most 20.</param>
/// <param name="SendDigest">Whether an email channel receives the weekly digest (ADR 0037).</param>
/// <param name="Send">
/// One message per incident, or every alert (ADR 0064). Per incident when left out, as for a new channel, so clients
/// written before ADR 0064 keep working.
/// </param>
/// <param name="WaitCriticalMinutes">
/// How long a message about a Critical waits before it is sent: 0, 2, 5, or 15 minutes. Defaults to 2.
/// </param>
/// <param name="WaitWarningMinutes">
/// How long a message about a Warning waits before it is sent: 0, 2, 5, or 15 minutes. Defaults to 5.
/// </param>
/// <param name="RemindHours">
/// How often a Critical incident nobody acknowledged is sent again: 0 for never, 1, 4, 12, or 24 hours. Defaults to
/// 4. Must be 0 for a channel told of every alert, which hears of alerts, not incidents.
/// </param>
/// <param name="Audience">
/// Who it is for: everyone, or one team (ADR 0065). Everyone when left out, so clients written before ADR 0065 keep
/// working.
/// </param>
/// <param name="Areas">
/// The areas it hears: Services, Databases, Hosts, Containers, Uptime, Jobs, or Veyra; empty or left out for all.
/// </param>
/// <param name="QuietHours">When it is quiet; <see langword="null"/> for never.</param>
public sealed record ChannelInput(
    string Name,
    ChannelKind Kind,
    bool Enabled,
    bool SendCritical,
    bool SendWarning,
    bool SendResolved,
    string? WebhookUrl,
    IReadOnlyList<string>? EmailRecipients,
    bool SendDigest = false,
    ChannelSendMode Send = ChannelSendMode.Incident,
    int WaitCriticalMinutes = 2,
    int WaitWarningMinutes = 5,
    int RemindHours = 4,
    ChannelAudienceInput? Audience = null,
    IReadOnlyList<string>? Areas = null,
    QuietHoursInput? QuietHours = null);
