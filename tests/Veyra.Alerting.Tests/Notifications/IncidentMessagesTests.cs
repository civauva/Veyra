using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.Incidents;
using Veyra.Alerting.Notifications;
using Veyra.Core.Alerts;
using Veyra.Testing;

namespace Veyra.Alerting.Tests.Notifications;

/// <summary>
/// The messages of ADR 0064 from end to end: queued in the transactions that change alerts and incidents, held while an
/// incident is quiet, built when sent, and skipped when nothing needs them any more.
/// </summary>
[Collection(PostgresGroup.Name)]
public sealed class IncidentMessagesTests(PostgresFixture postgres) : IDisposable
{
    private static readonly DateTimeOffset _noon = new(2026, 11, 10, 12, 0, 0, TimeSpan.Zero);

    private readonly FakeTimeProvider _clock = new(_noon);
    private readonly FakeWebhooks _webhooks = new();
    private readonly EphemeralDataProtectionProvider _keys = new();

    [Fact]
    public async Task DispatchAsync_CriticalIncident_SendsOneIncidentDocumentAfterTheCriticalWait()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        await AddWebhookAsync(database, ChannelSendMode.Incident);
        var (alerts, _) = Stores(database);
        await alerts.InsertAsync(Alert("payments", AlertSeverity.Critical), default);
        await alerts.InsertAsync(Alert("payments", AlertSeverity.Critical, "latency"), default);

        var early = await RunAsync(database);
        _clock.Advance(TimeSpan.FromMinutes(2));
        var due = await RunAsync(database);

        Assert.Equal((0, 1), (early, due));
        using var json = JsonDocument.Parse(Assert.Single(_webhooks.Received).Body);
        Assert.Equal(2, json.RootElement.GetProperty("version").GetInt32());
        Assert.Equal("incident.opened", json.RootElement.GetProperty("event").GetString());
        Assert.StartsWith("INC-", json.RootElement.GetProperty("incident").GetProperty("key").GetString());
        Assert.Equal(2, json.RootElement.GetProperty("alerts").GetArrayLength());
    }

    [Fact]
    public async Task DispatchAsync_IncidentResolvedWithinTheWait_SendsNothing()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        await AddWebhookAsync(database, ChannelSendMode.Incident);
        var (alerts, incidents) = Stores(database);
        var alert = Alert("payments", AlertSeverity.Warning);
        await alerts.InsertAsync(alert, default);
        await alerts.ResolveAsync(alert.Id, 0, _noon.AddMinutes(1), default);

        // Quiet from minute 1: the opened message due at minute 5 is held, and resolves at minute 6.
        _clock.Advance(TimeSpan.FromMinutes(5));
        await RunAsync(database);
        _clock.Advance(TimeSpan.FromMinutes(2));
        await RunAsync(database);

        Assert.Empty(_webhooks.Received);
        var incident = Assert.Single((await incidents.ListPageAsync(Everything(), default)).Items);
        Assert.Equal(IncidentStatus.Resolved, incident.Status);
        var message = Assert.Single(
            await new DeliveryStore(database).ListMessagesOfIncidentAsync(incident.Id, null, default));
        Assert.Equal(
            (IncidentNotice.Opened, DeliveryState.Skipped, IncidentOutbox.ResolvedWithinTheWait),
            (message.Notice, message.State, message.SkipReason));
    }

    [Fact]
    public async Task DispatchAsync_IncidentResolvedAfterItsOpenedMessageWent_SendsResolvedWhenTheQuietPeriodEnds()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        await AddWebhookAsync(database, ChannelSendMode.Incident);
        var (alerts, _) = Stores(database);
        var alert = Alert("payments", AlertSeverity.Critical);
        await alerts.InsertAsync(alert, default);
        _clock.Advance(TimeSpan.FromMinutes(2));
        await RunAsync(database);
        await alerts.ResolveAsync(alert.Id, 0, _noon.AddMinutes(3), default);

        _clock.Advance(TimeSpan.FromMinutes(5));
        await RunAsync(database);
        _clock.Advance(TimeSpan.FromMinutes(5));
        await RunAsync(database);

        Assert.Equal(["incident.opened", "incident.resolved"], Events());
    }

    [Fact]
    public async Task DispatchAsync_WarningIncidentBecomesCritical_SendsWorsenedAfterTheCriticalWait()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        await AddWebhookAsync(database, ChannelSendMode.Incident);
        var (alerts, _) = Stores(database);
        var alert = Alert("payments", AlertSeverity.Warning);
        await alerts.InsertAsync(alert, default);
        _clock.Advance(TimeSpan.FromMinutes(5));
        await RunAsync(database);

        await alerts.UpdateAsync(alert.Id, AlertSeverity.Critical, 0.2, 0.05, _noon.AddMinutes(6), default);
        _clock.Advance(TimeSpan.FromMinutes(3));
        await RunAsync(database);

        Assert.Equal(["incident.opened", "incident.worsened"], Events());
    }

    [Fact]
    public async Task DispatchAsync_WarningBecomesCriticalBeforeItsOpenedMessageWent_SendsOneOpenedSoonerSayingCritical()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        await AddWebhookAsync(database, ChannelSendMode.Incident);
        var (alerts, _) = Stores(database);
        var alert = Alert("payments", AlertSeverity.Warning);
        await alerts.InsertAsync(alert, default);

        await alerts.UpdateAsync(alert.Id, AlertSeverity.Critical, 0.2, 0.05, _noon.AddMinutes(1), default);
        _clock.Advance(TimeSpan.FromMinutes(3));
        await RunAsync(database);

        using var json = JsonDocument.Parse(Assert.Single(_webhooks.Received).Body);
        Assert.Equal("incident.opened", json.RootElement.GetProperty("event").GetString());
        Assert.StartsWith("Critical:", json.RootElement.GetProperty("text").GetString());
    }

    [Fact]
    public async Task RunAsync_CriticalIncidentNobodyAcknowledges_RemindsEveryIntervalUntilAcknowledged()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        await AddWebhookAsync(database, ChannelSendMode.Incident, remindHours: 1);
        var (alerts, incidents) = Stores(database);
        await alerts.InsertAsync(Alert("payments", AlertSeverity.Critical), default);
        _clock.Advance(TimeSpan.FromMinutes(2));
        await RunAsync(database);

        _clock.Advance(TimeSpan.FromMinutes(30));
        await RunAsync(database);
        _clock.Advance(TimeSpan.FromMinutes(31));
        await RunAsync(database);
        var id = Assert.Single((await incidents.ListPageAsync(Everything(), default)).Items).Id;
        await incidents.AcknowledgeAsync(id, null, "Ana", _clock.GetUtcNow(), default);
        await RunAsync(database);
        _clock.Advance(TimeSpan.FromHours(3));
        await RunAsync(database);

        Assert.Equal(["incident.opened", "incident.reminder", "incident.acknowledged"], Events());
    }

    [Fact]
    public async Task RunAsync_IncidentToldOnlyByOldAlertMessages_RemindsAcknowledgesAndResolvesWithNoLateOpened()
    {
        // Open during the upgrade: the channel heard of the alert by an alert message, then was told per incident.
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var channel = await AddWebhookAsync(database, ChannelSendMode.Alert);
        var (alerts, incidents) = Stores(database);
        var alert = Alert("payments", AlertSeverity.Critical);
        await alerts.InsertAsync(alert, default);
        _clock.Advance(TimeSpan.FromMinutes(2));
        await RunAsync(database);
        await SendPerIncidentAsync(database, channel, remindHours: 1);

        _clock.Advance(TimeSpan.FromMinutes(61));
        await RunAsync(database);
        var id = Assert.Single((await incidents.ListPageAsync(Everything(), default)).Items).Id;
        await incidents.AcknowledgeAsync(id, null, "Ana", _clock.GetUtcNow(), default);
        await RunAsync(database);
        await alerts.ResolveAsync(alert.Id, 0, _clock.GetUtcNow(), default);
        _clock.Advance(TimeSpan.FromMinutes(6));
        await RunAsync(database);

        // Told per incident now, the channel hears only the incident's resolution, not the alert's own.
        Assert.Equal(["opened", "incident.reminder", "incident.acknowledged", "incident.resolved"], Events());
        var messages = await new DeliveryStore(database).ListMessagesOfIncidentAsync(id, null, default);
        Assert.DoesNotContain(messages, message => message.Notice == IncidentNotice.Opened);
    }

    [Fact]
    public async Task DispatchAsync_IncidentToldOnlyByAnOldAlertMessageBecomesCritical_SendsWorsenedNotOpened()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var channel = await AddWebhookAsync(database, ChannelSendMode.Alert);
        var (alerts, _) = Stores(database);
        var alert = Alert("payments", AlertSeverity.Warning);
        await alerts.InsertAsync(alert, default);
        _clock.Advance(TimeSpan.FromMinutes(5));
        await RunAsync(database);
        await SendPerIncidentAsync(database, channel, remindHours: 0);

        await alerts.UpdateAsync(alert.Id, AlertSeverity.Critical, 0.2, 0.05, _noon.AddMinutes(6), default);
        _clock.Advance(TimeSpan.FromMinutes(3));
        await RunAsync(database);

        Assert.Equal(["opened", "incident.worsened"], Events());
    }

    [Fact]
    public async Task ResolveAsync_EveryAlertChannelWithinTheWait_SkipsTheOpenedAndSendsNoResolved()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var channel = await AddWebhookAsync(database, ChannelSendMode.Alert);
        var (alerts, _) = Stores(database);
        var alert = Alert("payments", AlertSeverity.Critical);
        await alerts.InsertAsync(alert, default);

        await alerts.ResolveAsync(alert.Id, 0, _noon.AddMinutes(1), default);
        _clock.Advance(TimeSpan.FromMinutes(10));
        await RunAsync(database);

        Assert.Empty(_webhooks.Received);
        var deliveries = new DeliveryStore(database);
        var delivery = Assert.Single(await deliveries.ListForAlertAsync(alert.Id, null, default));
        Assert.Equal(
            (DeliveryState.Skipped, IncidentOutbox.ResolvedWithinTheWait, (IncidentNotice?)null),
            (delivery.State, delivery.SkipReason, delivery.Notice));
        var activity = (await deliveries.GetActivityAsync(DateOnly.FromDateTime(_noon.UtcDateTime), 1, default))[channel.Id];
        Assert.Equal((0, 1), (activity.Days.Sum(day => day.Sent), activity.Days.Sum(day => day.Skipped)));
    }

    [Fact]
    public async Task DispatchAsync_EveryAlertChannelAfterTheWait_SendsTheAlertDocumentAsBefore()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        await AddWebhookAsync(database, ChannelSendMode.Alert);
        var (alerts, _) = Stores(database);
        var alert = Alert("payments", AlertSeverity.Critical);
        await alerts.InsertAsync(alert, default);

        var early = await RunAsync(database);
        _clock.Advance(TimeSpan.FromMinutes(2));
        await alerts.ResolveAsync(alert.Id, 0, _clock.GetUtcNow(), default);
        await RunAsync(database);

        Assert.Equal(0, early);
        Assert.Equal(["opened", "resolved"], Events());
    }

    public void Dispose() => _webhooks.Dispose();

    private static IncidentListQuery Everything() => new(_noon.AddDays(-1), _noon.AddDays(1), 50);

    private static (AlertStore Alerts, IncidentStore Incidents) Stores(NpgsqlDataSource database)
    {
        var alerts = new AlertStore(database, Grouping());

        return (alerts, new IncidentStore(database, alerts));
    }

    // The defaults: a 15-minute grouping window and a 5-minute quiet period.
    private static IncidentGrouping Grouping() => new(
        null,
        new TestOptionsMonitor<AlertingOptions>(new AlertingOptions()),
        NullLogger<IncidentGrouping>.Instance);

    private AlertState Alert(string service, AlertSeverity severity, string rule = "error-rate")
    {
        var now = _clock.GetUtcNow();

        return new AlertState(
            Guid.CreateVersion7(),
            rule,
            "production",
            AlertSubject.Service(service),
            severity,
            0.2,
            0.2,
            0.05,
            TimeSpan.FromMinutes(5),
            now,
            now,
            null);
    }

    // A webhook with the defaults of a new channel: Critical after 2 minutes, Warning after 5.
    private async Task<NotificationChannel> AddWebhookAsync(
        NpgsqlDataSource database,
        ChannelSendMode send,
        int remindHours = 0)
    {
        var url = new WebhookUrlProtector(_keys).Protect(new Uri("https://hooks.example.com/ops"));
        var channel = Channels.Webhook("ops") with
        {
            WebhookUrlProtected = url,
            Send = send,
            WaitCriticalMinutes = 2,
            WaitWarningMinutes = 5,
            RemindHours = remindHours,
        };

        return await new ChannelStore(database).InsertAsync(channel, CancellationToken.None);
    }

    // What the 0.6.3 upgrade did to a channel that was told of every alert: it is told once per incident from now on.
    private static async Task SendPerIncidentAsync(
        NpgsqlDataSource database,
        NotificationChannel channel,
        int remindHours)
    {
        await using var command = database.CreateCommand(
            "UPDATE alerting.channel SET send_mode = 1, remind_seconds = $2 WHERE id = $1");
        command.Parameters.AddWithValue(channel.Id);
        command.Parameters.AddWithValue(remindHours * 3600);

        await command.ExecuteNonQueryAsync();
    }

    // One dispatch run as the background service does it: the sweep, then the messages due.
    private async Task<int> RunAsync(NpgsqlDataSource database)
    {
        var options = new TestOptionsMonitor<AlertingOptions>(new AlertingOptions
        {
            PublicUrl = "https://veyra.example.com",
        });
        var dispatcher = new NotificationDispatcher(
            new DeliveryStore(database),
            new ChannelSender(
                new WebhookSender(_webhooks, options),
                new EmailSender(options),
                new WebhookUrlProtector(_keys)),
            options,
            _clock,
            NullLogger<NotificationDispatcher>.Instance,
            new IncidentSweep(database, Grouping()));

        await dispatcher.SweepAsync(default);

        return await dispatcher.DispatchAsync(default);
    }

    private List<string?> Events() =>
    [
        .. _webhooks.Received.Select(received =>
        {
            using var json = JsonDocument.Parse(received.Body);

            return json.RootElement.GetProperty("event").GetString();
        }),
    ];
}
