using Microsoft.Extensions.Options;
using Veyra.Alerting.Incidents;
using Veyra.Alerting.Notifications;
using Veyra.Core.Alerts;
using Veyra.Testing;

namespace Veyra.Alerting.Tests.Notifications;

[Collection(MailpitGroup.Name)]
public class EmailSenderTests(MailpitFixture mailpit)
{
    private static readonly Guid _incident = Guid.CreateVersion7();
    private static readonly Guid _channel = Guid.CreateVersion7();

    [Fact]
    public async Task SendAsync_SendsOneEmailToEveryRecipient()
    {
        var first = $"{Guid.NewGuid():N}@example.com";
        var second = $"{Guid.NewGuid():N}@example.com";

        var result = await Sender().SendAsync(
            [first, second],
            "On-call",
            NotificationMessages.Test("On-call"),
            CancellationToken.None);

        Assert.Equal(new SendResult(true, null, null), result);
        var email = Assert.Single(await mailpit.ReceivedByAsync(first));
        Assert.Equal("[Veyra] Test from Veyra: notifications to On-call work.", email.Subject);
        Assert.Equal("veyra@example.com", email.From);
        Assert.Equal([first, second], email.To);
        Assert.Contains("\"On-call\"", email.Text, StringComparison.Ordinal);
    }

    [Fact]
    public async Task SendAsync_SubjectAndBody_AreSentAsGiven()
    {
        var to = $"{Guid.NewGuid():N}@example.com";

        var result = await Sender().SendAsync([to], "[Veyra] Weekly digest", "Veyra's week.\n", default);

        Assert.True(result.Succeeded, result.Error);
        var email = Assert.Single(await mailpit.ReceivedByAsync(to));
        Assert.Equal("[Veyra] Weekly digest", email.Subject);
        Assert.Contains("Veyra's week.", email.Text, StringComparison.Ordinal);
    }

    [Fact]
    public async Task SendAsync_WithUserName_SignsIn()
    {
        var to = $"{Guid.NewGuid():N}@example.com";
        var smtp = Smtp();
        smtp.Username = "veyra";
        smtp.Password = "secret";

        var result = await Sender(smtp).SendAsync([to], "ops", NotificationMessages.Test("ops"), default);

        Assert.True(result.Succeeded, result.Error);
        Assert.Single(await mailpit.ReceivedByAsync(to));
    }

    [Fact]
    public async Task SendAsync_IncidentMessages_AreOneThreadUnderOneSubject()
    {
        var to = $"{Guid.NewGuid():N}@example.com";
        var opened = Incident(IncidentNotice.Opened, 1);
        var acknowledged = Incident(IncidentNotice.Acknowledged, 2);

        Assert.True((await Sender().SendAsync([to], "On-call", opened, default)).Succeeded);
        Assert.True((await Sender().SendAsync([to], "On-call", acknowledged, default)).Succeeded);

        var emails = await mailpit.ReceivedByAsync(to);
        var headers = await mailpit.HeadersAsync(to);
        Assert.Equal(2, emails.Count);
        Assert.All(emails, email => Assert.Equal("[Veyra] INC-42: orders logs 2% errors", email.Subject));
        Assert.StartsWith("Acknowledged by Ana", emails[0].Text, StringComparison.Ordinal);
        Assert.Equal($"<{opened.Email.MessageId}>", Assert.Single(headers[1]["Message-Id"]));
        Assert.Equal($"<{acknowledged.Email.MessageId}>", Assert.Single(headers[0]["Message-Id"]));
        Assert.Equal($"<{opened.Email.MessageId}>", Assert.Single(headers[0]["In-Reply-To"]));
        Assert.Equal($"<{opened.Email.MessageId}>", Assert.Single(headers[0]["References"]));
    }

    [Fact]
    public async Task SendAsync_NoServerSetUp_FailsWithoutTrying()
    {
        var result = await Sender(new SmtpOptions()).SendAsync(
            ["a@example.com"],
            "ops",
            NotificationMessages.Test("ops"),
            CancellationToken.None);

        Assert.False(result.Succeeded);
        Assert.Contains("VEYRA_SMTP_HOST", result.Error, StringComparison.Ordinal);
    }

    [Fact]
    public async Task SendAsync_ServerDown_FailsWithTheReason()
    {
        var smtp = Smtp();
        smtp.Host = "127.0.0.1";
        smtp.Port = 9;

        var result = await Sender(smtp).SendAsync(["a@example.com"], "ops", NotificationMessages.Test("ops"), default);

        Assert.False(result.Succeeded);
        Assert.StartsWith("Email failed: ", result.Error, StringComparison.Ordinal);
    }

    // A message about INC-42 on one channel, so the two of a test share a thread.
    private static IncidentMessage Incident(IncidentNotice notice, long deliveryId)
    {
        var at = new DateTimeOffset(2026, 11, 10, 12, 0, 0, TimeSpan.Zero);
        var alert = new AlertState(
            Guid.CreateVersion7(at),
            "error-rate",
            "production",
            AlertSubject.Service("orders"),
            AlertSeverity.Critical,
            0.02,
            0.02,
            0.01,
            TimeSpan.FromMinutes(5),
            at,
            at,
            null);
        var incident = new Incident(
            _incident,
            42,
            "production",
            "orders logs 2% errors",
            AlertSeverity.Critical,
            notice == IncidentNotice.Opened ? IncidentStatus.Open : IncidentStatus.Acknowledged,
            at,
            notice == IncidentNotice.Opened ? null : at.AddMinutes(5),
            null,
            notice == IncidentNotice.Opened ? null : "Ana",
            null,
            at,
            FirstTitle: "orders logs 2% errors");

        return NotificationMessages.ForIncident(
            notice,
            new IncidentSnapshot(incident, [alert]),
            _channel,
            deliveryId,
            new Uri("https://veyra.example.com"),
            at.AddMinutes(5));
    }

    private SmtpOptions Smtp() => new()
    {
        Host = mailpit.Host,
        Port = mailpit.SmtpPort,
        Security = SmtpSecurity.None,
        From = "Veyra <veyra@example.com>",
    };

    private EmailSender Sender(SmtpOptions? smtp = null) => new(
        new TestOptionsMonitor<AlertingOptions>(new AlertingOptions
        {
            Notifications = new NotificationOptions { Smtp = smtp ?? Smtp() },
        }));
}
