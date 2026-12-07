namespace Veyra.Alerting.Notifications;

/// <summary>Sends a message to a channel of either kind.</summary>
/// <param name="webhooks">Posts to webhooks.</param>
/// <param name="email">Sends email.</param>
/// <param name="urls">Decrypts stored webhook URLs.</param>
internal sealed class ChannelSender(WebhookSender webhooks, EmailSender email, WebhookUrlProtector urls)
{
    private const string _unreadableUrl =
        "The stored webhook URL cannot be read: Veyra's encryption keys changed. Enter the URL again.";

    /// <summary>Sends one message to one channel.</summary>
    /// <param name="channel">The channel.</param>
    /// <param name="message">The message.</param>
    /// <param name="cancellationToken">Cancels the try when Veyra stops.</param>
    /// <returns>How the try ended. Never throws for delivery failures.</returns>
    public Task<SendResult> SendAsync(
        NotificationChannel channel,
        NotificationMessage message,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(channel);

        if (channel.Kind == ChannelKind.Email)
        {
            return email.SendAsync(channel.EmailRecipients ?? [], NameInEmail(channel), message, cancellationToken);
        }

        var url = channel.WebhookUrlProtected is { } stored ? urls.Unprotect(stored) : null;

        return url is null
            ? Task.FromResult(SendResult.Failed(_unreadableUrl))
            : webhooks.SendAsync(url, message, cancellationToken);
    }

    /// <summary>Sends one message about an incident to one channel (ADR 0064).</summary>
    /// <param name="channel">The channel.</param>
    /// <param name="message">The message.</param>
    /// <param name="cancellationToken">Cancels the try when Veyra stops.</param>
    /// <returns>How the try ended. Never throws for delivery failures.</returns>
    public Task<SendResult> SendAsync(
        NotificationChannel channel,
        IncidentMessage message,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(channel);

        if (channel.Kind == ChannelKind.Email)
        {
            return email.SendAsync(channel.EmailRecipients ?? [], NameInEmail(channel), message, cancellationToken);
        }

        var url = channel.WebhookUrlProtected is { } stored ? urls.Unprotect(stored) : null;

        return url is null
            ? Task.FromResult(SendResult.Failed(_unreadableUrl))
            : webhooks.SendAsync(url, message, cancellationToken);
    }

    // A person's own channel is theirs, not one with a name others chose (ADR 0065).
    private static string? NameInEmail(NotificationChannel channel) =>
        channel.OwnerUserId is null ? channel.Name : null;
}
