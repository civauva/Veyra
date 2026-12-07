namespace Veyra.Alerting.Notifications;

/// <summary>A place where Veyra sends alert notifications, from <c>alerting.channel</c>.</summary>
/// <param name="Id">The channel's ID.</param>
/// <param name="Name">The name people know it by, unique ignoring case.</param>
/// <param name="Kind">Webhook or email.</param>
/// <param name="Enabled">Whether it receives anything. A channel that is off gets nothing, not even later.</param>
/// <param name="SendCritical">Whether it hears of alerts that open as, or rise to, critical.</param>
/// <param name="SendWarning">Whether it hears of alerts that open as warning.</param>
/// <param name="SendResolved">Whether it hears that an alert it was told about has resolved.</param>
/// <param name="WebhookUrlProtected">The webhook URL, encrypted with Data Protection. Null for email.</param>
/// <param name="WebhookUrlHint">The start of the webhook URL, safe to show. Null for email.</param>
/// <param name="EmailRecipients">The email addresses. Null for webhooks.</param>
/// <param name="CreatedAt">When it was added.</param>
/// <param name="UpdatedAt">When it was last changed.</param>
/// <param name="SendDigest">Whether an email channel receives the weekly digest (ADR 0037).</param>
/// <param name="Send">
/// One message per incident, or every alert (ADR 0064). Every alert unless set, as every channel was told before.
/// </param>
/// <param name="WaitCriticalMinutes">How long a message about a Critical waits, so a blip sends nothing.</param>
/// <param name="WaitWarningMinutes">How long a message about a Warning waits.</param>
/// <param name="RemindHours">
/// How often a Critical incident nobody acknowledged is sent again; 0 for never. Per incident channels only.
/// </param>
internal sealed record NotificationChannel(
    Guid Id,
    string Name,
    ChannelKind Kind,
    bool Enabled,
    bool SendCritical,
    bool SendWarning,
    bool SendResolved,
    string? WebhookUrlProtected,
    string? WebhookUrlHint,
    IReadOnlyList<string>? EmailRecipients,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    bool SendDigest = false,
    ChannelSendMode Send = ChannelSendMode.Alert,
    int WaitCriticalMinutes = 0,
    int WaitWarningMinutes = 0,
    int RemindHours = 0);
