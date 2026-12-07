using System.Globalization;
using System.Net.Sockets;
using MailKit;
using MailKit.Net.Smtp;
using MailKit.Security;
using Microsoft.Extensions.Options;
using MimeKit;

namespace Veyra.Alerting.Notifications;

/// <summary>Sends notifications as plain-text email through the SMTP server in Veyra's settings.</summary>
/// <param name="options">The Alerting settings with the SMTP server and the time limit per try.</param>
internal sealed class EmailSender(IOptionsMonitor<AlertingOptions> options)
{
    /// <summary>What every subject starts with, so mail rules can sort Veyra's emails.</summary>
    public const string SubjectPrefix = "[Veyra] ";

    /// <summary>Sends one message to every recipient in one email.</summary>
    /// <param name="recipients">The addresses.</param>
    /// <param name="channelName">
    /// The channel's name, named in the email so readers know where it came from; <see langword="null"/> for a
    /// person's own channel (ADR 0065).
    /// </param>
    /// <param name="message">What to send.</param>
    /// <param name="cancellationToken">Cancels the try when Veyra stops.</param>
    /// <returns>How the try ended. Never throws for SMTP or network failures.</returns>
    public async Task<SendResult> SendAsync(
        IReadOnlyList<string> recipients,
        string? channelName,
        NotificationMessage message,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);

        return await SendAsync(
            recipients,
            SubjectPrefix + message.Text,
            NotificationMessages.ToEmailBody(message, channelName),
            cancellationToken);
    }

    /// <summary>
    /// Sends one message about an incident as a message of the incident's thread (ADR 0064): the same subject, and
    /// headers that point at the thread's first message.
    /// </summary>
    /// <param name="recipients">The addresses.</param>
    /// <param name="channelName">
    /// The channel's name, named in the email so readers know where it came from; <see langword="null"/> for a
    /// person's own channel (ADR 0065).
    /// </param>
    /// <param name="message">What to send.</param>
    /// <param name="cancellationToken">Cancels the try when Veyra stops.</param>
    /// <returns>How the try ended. Never throws for SMTP or network failures.</returns>
    public Task<SendResult> SendAsync(
        IReadOnlyList<string> recipients,
        string? channelName,
        IncidentMessage message,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(message);

        return SendCoreAsync(
            recipients,
            message.Email.Subject,
            NotificationMessages.ToEmailBody(message, channelName),
            message.Email,
            cancellationToken);
    }

    /// <summary>Sends one plain-text email to every recipient, such as the weekly digest (ADR 0037).</summary>
    /// <param name="recipients">The addresses.</param>
    /// <param name="subject">The subject, as it is sent.</param>
    /// <param name="body">The body.</param>
    /// <param name="cancellationToken">Cancels the try when Veyra stops.</param>
    /// <returns>How the try ended. Never throws for SMTP or network failures.</returns>
    public Task<SendResult> SendAsync(
        IReadOnlyList<string> recipients,
        string subject,
        string body,
        CancellationToken cancellationToken) =>
        SendCoreAsync(recipients, subject, body, null, cancellationToken);

    // One email; a thread, when given, sets its Message-ID and points it at the thread's first message.
    private async Task<SendResult> SendCoreAsync(
        IReadOnlyList<string> recipients,
        string subject,
        string body,
        IncidentEmail? thread,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(recipients);

        var settings = options.CurrentValue.Notifications;
        var smtp = settings.Smtp;

        if (string.IsNullOrWhiteSpace(smtp.Host) || string.IsNullOrWhiteSpace(smtp.From))
        {
            return SendResult.Failed("No email server is set up. Set VEYRA_SMTP_HOST and VEYRA_SMTP_FROM.");
        }

        using var email = new MimeMessage();
        email.From.Add(MailboxAddress.Parse(smtp.From));

        foreach (var recipient in recipients)
        {
            email.To.Add(MailboxAddress.Parse(recipient));
        }

        email.Subject = subject;
        email.Body = new TextPart("plain") { Text = body };

        if (thread is not null)
        {
            email.MessageId = thread.MessageId;

            if (thread.ThreadId is { } first)
            {
                email.InReplyTo = first;
                email.References.Add(first);
            }
        }

        using var limit = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        limit.CancelAfter(settings.SendTimeout);

        using var client = new SmtpClient { Timeout = (int)settings.SendTimeout.TotalMilliseconds };

        try
        {
            await client.ConnectAsync(smtp.Host, smtp.Port, Security(smtp.Security), limit.Token);

            if (!string.IsNullOrEmpty(smtp.Username))
            {
                await client.AuthenticateAsync(smtp.Username, smtp.Password ?? string.Empty, limit.Token);
            }

            await client.SendAsync(email, limit.Token);
            await client.DisconnectAsync(quit: true, limit.Token);

            return new SendResult(true, null, null);
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            return SendResult.Failed(string.Create(
                CultureInfo.InvariantCulture,
                $"The email server did not answer within {settings.SendTimeout.TotalSeconds:0.#} s"));
        }
        catch (AuthenticationException)
        {
            return SendResult.Failed("The email server refused the user name or password.");
        }
        catch (Exception exception)
            when (exception is SmtpCommandException or SmtpProtocolException or SslHandshakeException
                or ServiceNotConnectedException or SocketException or IOException)
        {
            return SendResult.Failed($"Email failed: {exception.Message}");
        }
    }

    private static SecureSocketOptions Security(SmtpSecurity security) => security switch
    {
        SmtpSecurity.StartTls => SecureSocketOptions.StartTls,
        SmtpSecurity.SslOnConnect => SecureSocketOptions.SslOnConnect,
        SmtpSecurity.None => SecureSocketOptions.None,
        _ => SecureSocketOptions.Auto,
    };
}
