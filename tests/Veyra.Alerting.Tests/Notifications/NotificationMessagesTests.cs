using System.Text.Json;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.Incidents;
using Veyra.Alerting.Notifications;
using Veyra.Core.Alerts;
using Veyra.Core.Things;

namespace Veyra.Alerting.Tests.Notifications;

public class NotificationMessagesTests
{
    private static readonly DateTimeOffset _opened = new(2026, 11, 10, 6, 58, 0, TimeSpan.Zero);
    private static readonly Uri _site = new("https://veyra.example.com");
    private static readonly Guid _channel = new("0193a2b4-5c6d-7e8f-9a0b-0000000000c1");

    [Fact]
    public void For_Opened_NamesSeverityServiceRatioAndEnvironment()
    {
        var message = NotificationMessages.For(Event(AlertEventKind.Opened, 0.0624), Alert(), _site);

        Assert.Equal("opened", message.Event);
        Assert.Equal("Critical: payments-gateway logs 6.2% errors (production)", message.Text);
        Assert.Equal(new Uri($"https://veyra.example.com/alerts/{Alert().Id}"), message.Alert!.Url);
    }

    [Fact]
    public void For_Escalated_SaysItIsNowCritical()
    {
        var message = NotificationMessages.For(Event(AlertEventKind.Escalated, 0.05), Alert(), _site);

        Assert.Equal("escalated", message.Event);
        Assert.Equal("Now critical: payments-gateway logs 5% errors (production)", message.Text);
    }

    [Fact]
    public void For_EscalatedFromAdvice_IsTheFirstNoticeAndReadsAsOpened()
    {
        var alertEvent = Event(AlertEventKind.Escalated, 0.0624) with { Severity = AlertSeverity.Warning };

        var message = NotificationMessages.For(alertEvent, Alert(), _site, firstNotice: true);

        Assert.Equal("opened", message.Event);
        Assert.Equal("Warning: payments-gateway logs 6.2% errors (production)", message.Text);
    }

    [Fact]
    public void ToJson_ResolvedAfterEasingToAdvice_SaysWarning()
    {
        var resolved = Event(AlertEventKind.Resolved, 0.004) with { Severity = AlertSeverity.Advice };

        var message = NotificationMessages.For(resolved, Alert() with { ResolvedAt = _opened.AddHours(1) }, _site);

        Assert.Equal("warning", message.Alert!.Severity);
    }

    [Fact]
    public void For_Resolved_SaysHowLongItLasted()
    {
        var resolvedAt = _opened.AddMinutes(96);
        var alert = Alert() with { ResolvedAt = resolvedAt, Value = 0.004 };
        var resolved = Event(AlertEventKind.Resolved, 0.004) with { At = resolvedAt };

        var message = NotificationMessages.For(resolved, alert, _site);

        Assert.Equal("resolved", message.Event);
        Assert.Equal("Resolved: payments-gateway is back to 0.4% errors (production) after 1 h 36 min", message.Text);
        Assert.Equal(resolvedAt, message.Alert!.ResolvedAt);
    }

    [Fact]
    public void For_NoEnvironmentAndNoPublicUrl_LeavesThemOut()
    {
        var message = NotificationMessages.For(
            Event(AlertEventKind.Opened, 0.02) with { Severity = AlertSeverity.Warning },
            Alert() with { Environment = null },
            null);

        Assert.Equal("Warning: payments-gateway logs 2% errors", message.Text);
        Assert.Null(message.Alert!.Url);
    }

    [Fact]
    public void ToJson_HasEventTextAndTheAlertInCamelCase()
    {
        var message = NotificationMessages.For(Event(AlertEventKind.Opened, 0.0624), Alert(), _site);

        using var json = JsonDocument.Parse(NotificationMessages.ToJson(message));
        var root = json.RootElement;

        Assert.Equal(2, root.GetProperty("version").GetInt32());
        Assert.Equal("opened", root.GetProperty("event").GetString());
        Assert.Equal(message.Text, root.GetProperty("text").GetString());
        var alert = root.GetProperty("alert");
        Assert.Equal("error-rate", alert.GetProperty("rule").GetString());
        Assert.Equal("critical", alert.GetProperty("severity").GetString());
        Assert.Equal("payments-gateway", alert.GetProperty("service").GetString());
        Assert.Equal("production", alert.GetProperty("environment").GetString());
        Assert.Equal(0.0624, alert.GetProperty("value").GetDouble());
        Assert.Equal(0.05, alert.GetProperty("threshold").GetDouble());
        Assert.Equal("2026-11-10T06:58:00+00:00", alert.GetProperty("openedAt").GetString());
        Assert.Equal(JsonValueKind.Null, alert.GetProperty("resolvedAt").ValueKind);
        Assert.Equal($"https://veyra.example.com/alerts/{Alert().Id}", alert.GetProperty("url").GetString());
    }

    [Fact]
    public void ToJson_AlertInAnIncident_KeepsTheAlertLinkAndAddsTheIncident()
    {
        var incident = Guid.CreateVersion7();
        var message = NotificationMessages.For(Event(AlertEventKind.Opened, 0.0624), Alert(), _site, (incident, 42));

        using var json = JsonDocument.Parse(NotificationMessages.ToJson(message));
        var root = json.RootElement;

        Assert.Equal($"https://veyra.example.com/alerts/{Alert().Id}", root.GetProperty("alert").GetProperty("url").GetString());
        var grouped = root.GetProperty("incident");
        Assert.Equal(incident, grouped.GetProperty("id").GetGuid());
        Assert.Equal("INC-42", grouped.GetProperty("key").GetString());
        Assert.Equal($"https://veyra.example.com/incidents/{incident}", grouped.GetProperty("url").GetString());
    }

    [Fact]
    public void ToEmailBody_AlertInAnIncident_LinksTheIncident()
    {
        var incident = Guid.CreateVersion7();
        var message = NotificationMessages.For(Event(AlertEventKind.Opened, 0.0624), Alert(), _site, (incident, 42));

        var body = NotificationMessages.ToEmailBody(message, "ops");

        Assert.Contains($"Incident:     INC-42 https://veyra.example.com/incidents/{incident}\n", body, StringComparison.Ordinal);
    }

    [Fact]
    public void ToJson_AlertInNoIncident_HasANullIncident()
    {
        var message = NotificationMessages.For(Event(AlertEventKind.Opened, 0.0624), Alert(), _site);

        Assert.Contains("\"incident\":null", NotificationMessages.ToJson(message), StringComparison.Ordinal);
    }

    [Fact]
    public void Test_HasNoAlertAndNamesTheChannel()
    {
        var message = NotificationMessages.Test("#ops-alerts");

        Assert.Equal("test", message.Event);
        Assert.Equal("Test from Veyra: notifications to #ops-alerts work.", message.Text);
        Assert.Null(message.Alert);
        Assert.Contains("\"alert\":null", NotificationMessages.ToJson(message), StringComparison.Ordinal);
    }

    [Fact]
    public void ToEmailBody_ListsTheFactsAndTheLink()
    {
        var message = NotificationMessages.For(Event(AlertEventKind.Opened, 0.0624), Alert(), _site);

        var body = NotificationMessages.ToEmailBody(message, "On-call");

        Assert.StartsWith(message.Text + "\n\n", body, StringComparison.Ordinal);
        Assert.Contains("Error rate:   6.2% of records over 5 min (critical from 5%)", body, StringComparison.Ordinal);
        Assert.Contains("Opened:       2026-11-10 06:58 UTC", body, StringComparison.Ordinal);
        Assert.Contains($"Details:      https://veyra.example.com/alerts/{Alert().Id}", body, StringComparison.Ordinal);
        Assert.Contains("\"On-call\"", body, StringComparison.Ordinal);
    }

    [Fact]
    public void For_DiskFillingOpened_SaysWhenTheDiskIsFull()
    {
        var alert = Disk("disk-filling", value: 9.2, threshold: 14);

        var message = NotificationMessages.For(Event(AlertEventKind.Opened, 9.2) with { Severity = AlertSeverity.Warning }, alert, _site);

        Assert.Equal("Warning: disk / on web-01 is full in 9 days (production)", message.Text);
    }

    [Fact]
    public void For_DiskFillingResolvedNotFilling_SaysItStoppedFilling()
    {
        var resolvedAt = _opened.AddHours(5);
        var alert = Disk("disk-filling", value: 365, threshold: 14) with { ResolvedAt = resolvedAt };
        var resolved = Event(AlertEventKind.Resolved, 365) with { At = resolvedAt };

        var message = NotificationMessages.For(resolved, alert, _site);

        Assert.Equal("Resolved: disk / on web-01 is no longer filling (production) after 5 h", message.Text);
    }

    [Fact]
    public void For_DiskSpaceEscalated_SaysHowFullTheDiskIs()
    {
        var alert = Disk("disk-space", value: 0.961, threshold: 0.95);

        var message = NotificationMessages.For(Event(AlertEventKind.Escalated, 0.961), alert, _site);

        Assert.Equal("Now critical: disk / on web-01 is 96.1% full (production)", message.Text);
    }

    [Fact]
    public void For_LatencyOpenedAndResolved_NamesTheP95()
    {
        var alert = Alert() with { Rule = "latency-p95", Value = 3.4, Threshold = 3 };
        var resolvedAt = _opened.AddMinutes(25);

        var opened = NotificationMessages.For(Event(AlertEventKind.Opened, 3.4), alert, _site);
        var resolved = NotificationMessages.For(
            Event(AlertEventKind.Resolved, 0.42) with { At = resolvedAt },
            alert with { ResolvedAt = resolvedAt },
            _site);

        Assert.Equal("Critical: payments-gateway answers slowly, p95 3.4 s (production)", opened.Text);
        Assert.Equal("Resolved: payments-gateway is back to p95 420 ms (production) after 25 min", resolved.Text);
    }

    [Fact]
    public void ToJson_HostAlert_HasTheBlockAndNoService()
    {
        var message = NotificationMessages.For(Event(AlertEventKind.Opened, 9.2), Disk("disk-filling", 9.2, 14), _site);

        using var json = JsonDocument.Parse(NotificationMessages.ToJson(message));
        var alert = json.RootElement.GetProperty("alert");

        Assert.Equal(JsonValueKind.Null, alert.GetProperty("service").ValueKind);
        Assert.Equal("host", alert.GetProperty("block").GetProperty("kind").GetString());
        Assert.Equal("web-01", alert.GetProperty("block").GetProperty("name").GetString());
        Assert.Equal("/", alert.GetProperty("block").GetProperty("part").GetString());
        Assert.Equal("days", alert.GetProperty("unit").GetString());
    }

    [Fact]
    public void ToJson_ServiceAlert_KeepsTheServiceBesideTheBlock()
    {
        var message = NotificationMessages.For(Event(AlertEventKind.Opened, 0.0624), Alert(), _site);

        using var json = JsonDocument.Parse(NotificationMessages.ToJson(message));
        var alert = json.RootElement.GetProperty("alert");

        Assert.Equal("payments-gateway", alert.GetProperty("service").GetString());
        Assert.Equal("service", alert.GetProperty("block").GetProperty("kind").GetString());
        Assert.Equal(JsonValueKind.Null, alert.GetProperty("block").GetProperty("part").ValueKind);
        Assert.Equal("ratio", alert.GetProperty("unit").GetString());
    }

    [Fact]
    public void ToEmailBody_DiskAlert_NamesTheHostTheDiskAndTheForecast()
    {
        var message = NotificationMessages.For(
            Event(AlertEventKind.Opened, 9.2) with { Severity = AlertSeverity.Warning },
            Disk("disk-filling", 9.2, 14) with { Severity = AlertSeverity.Warning },
            _site);

        var body = NotificationMessages.ToEmailBody(message, "On-call");

        Assert.Contains("Host:         web-01", body, StringComparison.Ordinal);
        Assert.Contains("Disk:         /", body, StringComparison.Ordinal);
        Assert.Contains("Full in:      9 days at the pace of the last day (warning within 14 days)", body, StringComparison.Ordinal);
        Assert.DoesNotContain("Service:", body, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(AlertEventKind.Opened, 3, "Critical: The Veyra agent on web-01 is losing telemetry (production)")]
    [InlineData(AlertEventKind.Resolved, 0, "Resolved: The Veyra agent on web-01 has lost nothing for 10 min (production)")]
    public void For_AgentLoss_SaysTheHostsAgentLosesTelemetryAndWhenItStopped(
        AlertEventKind kind,
        double value,
        string expected)
    {
        var alert = Alert() with
        {
            Rule = "agent-loss",
            Subject = AlertSubject.Host("web-01"),
            Value = value,
            Peak = 3,
            Threshold = 1,
            Window = TimeSpan.FromMinutes(10),
        };

        var message = NotificationMessages.For(Event(kind, value), alert, _site);
        var body = NotificationMessages.ToEmailBody(message, "On-call");

        // A resolution also says how long it lasted, after the words checked here.
        Assert.StartsWith(expected, message.Text, StringComparison.Ordinal);
        Assert.Contains("Host:         web-01", body, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(AlertSeverity.Warning, 1, "Warning: payments-gateway: a new issue, #42 TimeoutException (production)")]
    [InlineData(
        AlertSeverity.Critical,
        2,
        "Critical: payments-gateway: issue #42 TimeoutException came back after it was resolved (production)")]
    public void For_NewIssue_NamesTheServiceAndTheIssue(AlertSeverity severity, double value, string expected)
    {
        var alert = Alert() with
        {
            Rule = "new-issue",
            Severity = severity,
            Subject = new AlertSubject(AlertBlockKind.Service, "payments-gateway", "#42 TimeoutException"),
            Value = value,
            Peak = value,
            Threshold = 1,
            Window = TimeSpan.FromHours(24),
        };

        var opened = Event(AlertEventKind.Opened, value) with { Severity = severity };

        var message = NotificationMessages.For(opened, alert, _site);
        var body = NotificationMessages.ToEmailBody(message, "On-call");

        Assert.StartsWith(expected, message.Text, StringComparison.Ordinal);
        Assert.Contains("#42 TimeoutException", body, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("db-backup-age", "shop", 31 * 3600, "Critical: SQL Server sql-prod-01: shop has no backup for 1 d 7 h (production)")]
    [InlineData("db-long-query", "shop", 840, "Critical: SQL Server sql-prod-01: a query in shop has run for 14 min (production)")]
    [InlineData("db-blocking", null, 3, "Critical: SQL Server sql-prod-01: 3 sessions blocked for 5 min (production)")]
    [InlineData("db-deadlocks", null, 1, "Critical: SQL Server sql-prod-01: 1 deadlock in 15 min (production)")]
    [InlineData("db-agent-job", "Nightly full backup - shop", 1, "Critical: SQL Server sql-prod-01: SQL Agent job Nightly full backup - shop failed (production)")]
    public void For_DatabaseRules_NameTheServerAndPartInWords(string rule, string? part, double value, string expected)
    {
        var alert = Alert() with
        {
            Rule = rule,
            Subject = AlertSubject.Database("microsoft.sql_server sql-prod-01", part),
            Value = value,
            Peak = value,
        };

        var message = NotificationMessages.For(Event(AlertEventKind.Opened, value), alert, _site);

        Assert.Equal(expected, message.Text);
        Assert.Equal("database", message.Alert!.Block.Kind);
        Assert.Null(message.Alert.Service);
    }

    [Theory]
    [InlineData(
        "db-connections",
        null,
        AlertEventKind.Opened,
        0.86,
        "Critical: PostgreSQL pg-main: connections at 86% of the maximum (production)")]
    [InlineData(
        "db-connections",
        null,
        AlertEventKind.Resolved,
        0.7,
        "Resolved: PostgreSQL pg-main: connections are back to 70% of the maximum (production) after 36 min")]
    [InlineData(
        "db-wraparound",
        "shop",
        AlertEventKind.Opened,
        0.52,
        "Critical: PostgreSQL pg-main: shop is at 52% of transaction ID wraparound (production)")]
    [InlineData(
        "db-wraparound",
        "shop",
        AlertEventKind.Resolved,
        0.03,
        "Resolved: PostgreSQL pg-main: shop is back to 3% of transaction ID wraparound (production) after 36 min")]
    [InlineData(
        "db-blocking",
        null,
        AlertEventKind.Opened,
        2,
        "Critical: PostgreSQL pg-main: 2 sessions blocked for 5 min (production)")]
    public void For_PostgresRules_NameTheServerAndDatabaseInWords(
        string rule,
        string? part,
        AlertEventKind kind,
        double value,
        string expected)
    {
        var alert = Alert() with
        {
            Rule = rule,
            Subject = AlertSubject.Database("postgresql pg-main", part),
            Value = value,
            Peak = value,
        };

        var message = NotificationMessages.For(Event(kind, value) with { At = _opened.AddMinutes(36) }, alert, _site);

        Assert.Equal(expected, message.Text);
        Assert.Equal(("database", part), (message.Alert!.Block.Kind, message.Alert.Block.Part));
    }

    [Fact]
    public void ToEmailBody_WraparoundAlert_SaysTheShareOfTheLimit()
    {
        var alert = Alert() with
        {
            Rule = "db-wraparound",
            Subject = AlertSubject.Database("postgresql pg-main", "shop"),
            Value = 0.52,
            Peak = 0.52,
            Threshold = 0.5,
        };

        var body = NotificationMessages.ToEmailBody(
            NotificationMessages.For(Event(AlertEventKind.Opened, 0.52), alert, _site),
            "on call");

        Assert.Contains("Server:       PostgreSQL pg-main", body, StringComparison.Ordinal);
        Assert.Contains("Database:     shop", body, StringComparison.Ordinal);
        Assert.Contains(
            "Wraparound:   52% of the transaction ID limit (critical from 50%)",
            body,
            StringComparison.Ordinal);
    }

    [Fact]
    public void ToEmailBody_DatabaseAlert_NamesTheServerAndDatabase()
    {
        var alert = Alert() with
        {
            Rule = "db-backup-age",
            Subject = AlertSubject.Database("microsoft.sql_server sql-prod-01", "shop"),
            Value = 31 * 3600,
            Peak = 31 * 3600,
            Threshold = 26 * 3600,
        };

        var body = NotificationMessages.ToEmailBody(
            NotificationMessages.For(Event(AlertEventKind.Opened, 31 * 3600), alert, _site),
            "on call");

        Assert.Contains("Server:       SQL Server sql-prod-01", body, StringComparison.Ordinal);
        Assert.Contains("Database:     shop", body, StringComparison.Ordinal);
        Assert.Contains("Last backup:  1 d 7 h ago (critical from 1 d 2 h)", body, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(
        "container-restarts",
        AlertEventKind.Opened,
        3,
        "Critical: Container shop-api on web-01 restarted 3 times in 15 minutes (production)")]
    [InlineData(
        "container-restarts",
        AlertEventKind.Resolved,
        0,
        "Resolved: Container shop-api on web-01 had no restart for 15 minutes (production) after 36 min")]
    [InlineData(
        "container-memory",
        AlertEventKind.Opened,
        0.93,
        "Critical: Container shop-api on web-01 uses 93% of its memory limit (production)")]
    [InlineData(
        "container-memory",
        AlertEventKind.Resolved,
        0.8,
        "Resolved: Container shop-api on web-01 is back to 80% of its memory limit (production) after 36 min")]
    public void For_ContainerRules_NameTheContainerAndItsHostInWords(
        string rule,
        AlertEventKind kind,
        double value,
        string expected)
    {
        var alert = Alert() with
        {
            Rule = rule,
            Subject = AlertSubject.Container("shop-api", "web-01"),
            Value = value,
            Peak = value,
        };

        var message = NotificationMessages.For(Event(kind, value) with { At = _opened.AddMinutes(36) }, alert, _site);

        Assert.Equal(expected, message.Text);
        var block = message.Alert!.Block;
        Assert.Equal(("container", "shop-api", "web-01"), (block.Kind, block.Name, block.Part));
        Assert.Null(message.Alert.Service);
    }

    [Fact]
    public void ToEmailBody_ContainerAlert_NamesTheContainerItsHostAndTheMemory()
    {
        var alert = Alert() with
        {
            Rule = "container-memory",
            Subject = AlertSubject.Container("shop-api", "web-01"),
            Value = 0.93,
            Peak = 0.96,
            Threshold = 0.9,
        };

        var body = NotificationMessages.ToEmailBody(
            NotificationMessages.For(Event(AlertEventKind.Opened, 0.93), alert, _site),
            "on call");

        Assert.Contains("Container:    shop-api", body, StringComparison.Ordinal);
        Assert.Contains("Host:         web-01", body, StringComparison.Ordinal);
        Assert.Contains("Memory:       93% of its limit (critical from 90%)", body, StringComparison.Ordinal);
    }

    private static AlertState Disk(string rule, double value, double threshold) => Alert() with
    {
        Rule = rule,
        Subject = AlertSubject.Host("web-01", "/"),
        Value = value,
        Peak = value,
        Threshold = threshold,
    };

    private static AlertEvent Event(AlertEventKind kind, double value) =>
        new(1, Alert().Id, kind, AlertSeverity.Critical, value, _opened);

    [Theory]
    [InlineData(AlertEventKind.Opened, 1, "Warning: CustomerSync: job Nightly sync failed (production)")]
    [InlineData(AlertEventKind.Resolved, 0, "Resolved: CustomerSync: job Nightly sync succeeded again (production)")]
    [InlineData(AlertEventKind.Resolved, 1, "Resolved: CustomerSync: job Nightly sync had no run in 30 days (production)")]
    public void For_JobFailed_NamesTheServiceAndTheJob(AlertEventKind kind, double value, string expected)
    {
        var alert = Alert() with
        {
            Rule = "job-failed",
            Severity = AlertSeverity.Warning,
            Subject = new AlertSubject(AlertBlockKind.Service, "CustomerSync", "Nightly sync"),
            Value = value,
            Peak = 1,
            Threshold = 1,
            Window = TimeSpan.FromDays(1),
        };
        var happened = Event(kind, value) with { Severity = AlertSeverity.Warning };

        var message = NotificationMessages.For(happened, alert, _site);
        var body = NotificationMessages.ToEmailBody(message, "On-call");

        // A resolution also says how long it lasted, after the words checked here.
        Assert.StartsWith(expected, message.Text, StringComparison.Ordinal);
        Assert.Contains("Service:      CustomerSync", body, StringComparison.Ordinal);
        Assert.Contains("Job:          Nightly sync", body, StringComparison.Ordinal);
        Assert.Contains($"Last run:     {(value >= 1 ? "failed" : "succeeded")}", body, StringComparison.Ordinal);
    }

    [Fact]
    public void For_NPlusOne_NamesTheServiceTheRouteAndTheRepeats()
    {
        var alert = Alert() with
        {
            Rule = "n-plus-one",
            Severity = AlertSeverity.Warning,
            Subject = new AlertSubject(AlertBlockKind.Service, "shop-api", "GET /orders · SELECT customers"),
            Value = 24,
            Peak = 24,
            Threshold = 10,
            Window = TimeSpan.FromMinutes(15),
        };

        var opened = Event(AlertEventKind.Opened, 24) with { Severity = AlertSeverity.Warning };

        var message = NotificationMessages.For(opened, alert, _site);
        var body = NotificationMessages.ToEmailBody(message, "On-call");

        Assert.StartsWith(
            "Warning: shop-api runs one query 24 times in a request: GET /orders · SELECT customers",
            message.Text,
            StringComparison.Ordinal);
        Assert.Contains("24 calls in one request", body, StringComparison.Ordinal);
    }

    [Fact]
    public void ForIncident_Opened_IsAVersion2IncidentDocumentWithItsLinksAndOpenAlerts()
    {
        var snapshot = Snapshot(Alert(), Alert() with { Id = Guid.CreateVersion7(), Rule = "latency" });

        var message = NotificationMessages.ForIncident(IncidentNotice.Opened, snapshot, _channel, 7, _site, _opened);
        using var json = JsonDocument.Parse(NotificationMessages.ToJson(message));

        var root = json.RootElement;
        Assert.Equal(
            (2, "incident.opened", "Critical: INC-42 payments-gateway logs 21.6% errors, and 1 more (production)"),
            (root.GetProperty("version").GetInt32(), root.GetProperty("event").GetString(), root.GetProperty("text").GetString()));
        var incident = root.GetProperty("incident");
        Assert.Equal(("INC-42", "critical", "open"), (
            incident.GetProperty("key").GetString(),
            incident.GetProperty("severity").GetString(),
            incident.GetProperty("state").GetString()));
        Assert.Equal(
            $"https://veyra.example.com/incidents/{snapshot.Incident.Id}?act=acknowledge",
            incident.GetProperty("acknowledgeUrl").GetString());
        Assert.Equal(2, root.GetProperty("alerts").GetArrayLength());
        Assert.False(root.TryGetProperty("email", out _));
    }

    [Fact]
    public void ForIncident_LaterMessages_ReplyInTheThreadOfTheOpenedMessageUnderOneSubject()
    {
        var snapshot = Snapshot(Alert());

        var opened = NotificationMessages.ForIncident(IncidentNotice.Opened, snapshot, _channel, 7, _site, _opened);
        var reminder = NotificationMessages.ForIncident(
            IncidentNotice.Reminder,
            snapshot with { Incident = snapshot.Incident with { Title = "a worse title" } },
            _channel,
            9,
            _site,
            _opened.AddHours(4));

        var thread = $"incident-{snapshot.Incident.Id}-{_channel}@veyra.example.com";
        Assert.Equal((thread, null), (opened.Email.MessageId, opened.Email.ThreadId));
        Assert.Equal(
            ($"incident-{snapshot.Incident.Id}-{_channel}-9@veyra.example.com", thread),
            (reminder.Email.MessageId, reminder.Email.ThreadId));
        Assert.Equal("[Veyra] INC-42: payments-gateway logs 21.6% errors", opened.Email.Subject);
        Assert.Equal(opened.Email.Subject, reminder.Email.Subject);
        Assert.StartsWith(
            "Reminder: still Critical, nobody acknowledged it for 4 hours",
            NotificationMessages.ToEmailBody(reminder, "On-call"),
            StringComparison.Ordinal);
    }

    [Fact]
    public void ForIncident_ResolvedWithNoOpenAlert_ListsEveryAlertAsEnded()
    {
        var resolved = Alert() with { ResolvedAt = _opened.AddMinutes(30), Value = 0.01 };
        var snapshot = Snapshot(resolved);
        snapshot = snapshot with
        {
            Incident = snapshot.Incident with
            {
                Status = IncidentStatus.Resolved,
                ResolvedAt = _opened.AddMinutes(35),
            },
        };

        var message = NotificationMessages.ForIncident(IncidentNotice.Resolved, snapshot, _channel, 8, _site, _opened);

        Assert.Equal("incident.resolved", message.Event);
        Assert.StartsWith("Resolved: INC-42", message.Text, StringComparison.Ordinal);
        Assert.StartsWith("Ended: ", Assert.Single(message.Email.AlertLines), StringComparison.Ordinal);
    }

    [Fact]
    public void For_ThingWithADisplayName_NamesItByItInWordsAndKeepsItsNameInTheDocument()
    {
        var names = new ThingNames([new ThingName(AlertBlockKind.Service, "Payments-Gateway", "Payments")]);

        var message = NotificationMessages.For(Event(AlertEventKind.Opened, 0.0624), Alert(), _site, names: names);
        var body = NotificationMessages.ToEmailBody(message, "On-call");

        Assert.Equal("Critical: Payments logs 6.2% errors (production)", message.Text);
        Assert.Equal("payments-gateway", message.Alert!.Block.Name);
        // The details under the first line keep the name in telemetry, which says exactly what is meant.
        Assert.StartsWith("Critical: Payments logs", body, StringComparison.Ordinal);
    }

    [Fact]
    public void For_ServerHostAndContainerWithDisplayNames_NameThemByThem()
    {
        var names = new ThingNames(
        [
            new ThingName(AlertBlockKind.Database, "microsoft.sql_server sql01", "Orders database"),
            new ThingName(AlertBlockKind.Host, "web-01", "Web server"),
            new ThingName(AlertBlockKind.Container, "web-01/shop-api", "Shop API"),
        ]);
        var server = Alert() with { Rule = "db-deadlocks", Subject = AlertSubject.Database("microsoft.sql_server sql01") };
        var disk = Alert() with { Rule = "disk-space", Subject = AlertSubject.Host("web-01", "/"), Value = 0.95 };
        var container = Alert() with { Rule = "container-restarts", Subject = AlertSubject.Container("shop-api", "web-01") };

        Assert.StartsWith(
            "Critical: Orders database: 3 deadlocks",
            NotificationMessages.For(Event(AlertEventKind.Opened, 3), server, _site, names: names).Text,
            StringComparison.Ordinal);
        Assert.StartsWith(
            "Critical: disk / on Web server is 95% full",
            NotificationMessages.For(Event(AlertEventKind.Opened, 0.95), disk, _site, names: names).Text,
            StringComparison.Ordinal);
        Assert.StartsWith(
            "Critical: Shop API on Web server restarted",
            NotificationMessages.For(Event(AlertEventKind.Opened, 4), container, _site, names: names).Text,
            StringComparison.Ordinal);
    }

    [Fact]
    public void ForIncident_ThingWithADisplayName_NamesItByItInTheTextTitleSubjectAndLines()
    {
        var names = new ThingNames([new ThingName(AlertBlockKind.Service, "payments-gateway", "Payments")]);

        var message = NotificationMessages.ForIncident(
            IncidentNotice.Opened,
            Snapshot(Alert()),
            _channel,
            7,
            _site,
            _opened,
            names);

        Assert.Equal("Critical: INC-42 Payments logs 21.6% errors (production)", message.Text);
        Assert.Equal("Payments logs 21.6% errors", message.Incident.Title);
        Assert.Equal("[Veyra] INC-42: Payments logs 21.6% errors", message.Email.Subject);
        Assert.Equal("Critical: Payments logs 21.6% errors", Assert.Single(message.Email.AlertLines));
        Assert.Equal("payments-gateway", Assert.Single(message.Alerts).Block.Name);
    }

    [Fact]
    public void Speak_NameInsideAnotherName_IsLeftAlone()
    {
        var names = new ThingNames([new ThingName(AlertBlockKind.Service, "checkout", "Checkout")]);

        var words = NotificationMessages.Speak(
            "checkout-web calls checkout",
            [AlertSubject.Service("checkout")],
            names);

        Assert.Equal("checkout-web calls Checkout", words);
    }

    [Theory]
    [InlineData(IncidentNotice.Opened, "Resolved", "resolved")]
    [InlineData(IncidentNotice.Reminder, "Acknowledged", "acknowledged")]
    [InlineData(IncidentNotice.Reminder, "Open", null)]
    [InlineData(IncidentNotice.Acknowledged, "Acknowledged", null)]
    [InlineData(IncidentNotice.Resolved, "Resolved", null)]
    public void SkipReason_IncidentAsItIsNow_SkipsOnlyWhatItNoLongerNeeds(
        IncidentNotice notice,
        string status,
        string? reason)
    {
        // The status is internal, so it comes in by name.
        Assert.Equal(reason, NotificationMessages.SkipReason(notice, Enum.Parse<IncidentStatus>(status)));
    }

    private static IncidentSnapshot Snapshot(params AlertState[] alerts) => new(
        new Incident(
            new Guid("0193a2b4-5c6d-7e8f-9a0b-000000000042"),
            42,
            "production",
            "payments-gateway logs 21.6% errors",
            AlertSeverity.Critical,
            IncidentStatus.Open,
            _opened,
            null,
            null,
            null,
            null,
            _opened,
            FirstTitle: "payments-gateway logs 21.6% errors"),
        alerts);

    private static AlertState Alert() => new(
        Id: new Guid("0193a2b4-5c6d-7e8f-9a0b-1c2d3e4f5a6b"),
        Rule: "error-rate",
        Environment: "production",
        Subject: AlertSubject.Service("payments-gateway"),
        Severity: AlertSeverity.Critical,
        Value: 0.216,
        Peak: 0.241,
        Threshold: 0.05,
        Window: TimeSpan.FromMinutes(5),
        OpenedAt: _opened,
        UpdatedAt: _opened.AddMinutes(36),
        ResolvedAt: null);
}
