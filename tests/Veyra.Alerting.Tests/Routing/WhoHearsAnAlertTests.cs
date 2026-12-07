using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.Incidents;
using Veyra.Alerting.Notifications;
using Veyra.Alerting.Routing;
using Veyra.Alerting.Tests.Notifications;
using Veyra.Core.Alerts;
using Veyra.Core.Security;
using Veyra.Testing;

namespace Veyra.Alerting.Tests.Routing;

/// <summary>
/// Who hears an alert, from end to end (ADR 0065): a team's channel, a person's own channel about what they follow,
/// quiet hours, and the audience as it is when a message goes.
/// </summary>
[Collection(PostgresGroup.Name)]
public sealed class WhoHearsAnAlertTests(PostgresFixture postgres) : IDisposable
{
    // A Monday, 23:00 UTC: inside quiet hours of 22:00 until 07:00.
    private static readonly DateTimeOffset _night = new(2026, 12, 7, 23, 0, 0, TimeSpan.Zero);

    private static readonly ReadScope _databasesTeam = new(
        new HashSet<string> { "production" },
        new VisibleBlocks(["database:production:microsoft.sql_server pg-main"]));

    private readonly FakeTimeProvider _clock = new(_night);
    private readonly FakeWebhooks _webhooks = new();
    private readonly EphemeralDataProtectionProvider _keys = new();
    private readonly FakeTeams _teams = new();
    private readonly FakePeople _people = new();

    [Fact]
    public async Task InsertAsync_AlertOutsideTheTeamsScope_QueuesNothingForTheTeamsChannel()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var team = _teams.Add("DBAs", _databasesTeam);
        await AddWebhookAsync(database, channel => channel with { TeamId = team });
        var (alerts, incidents) = Stores(database);

        await alerts.InsertAsync(Alert(AlertSubject.Service("payments"), AlertSeverity.Critical), default);

        Assert.Empty(await MessagesAsync(database, incidents));
    }

    [Fact]
    public async Task DispatchAsync_AlertTheTeamSees_SendsItsMessageNamingItsBlock()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var team = _teams.Add("DBAs", _databasesTeam);
        await AddWebhookAsync(database, channel => channel with { TeamId = team });
        var (alerts, _) = Stores(database);
        await alerts.InsertAsync(
            Alert(AlertSubject.Database("microsoft.sql_server pg-main"), AlertSeverity.Critical),
            default);

        _clock.Advance(TimeSpan.FromMinutes(2));
        await RunAsync(database);

        using var json = JsonDocument.Parse(Assert.Single(_webhooks.Received).Body);
        var alert = Assert.Single(json.RootElement.GetProperty("alerts").EnumerateArray());
        Assert.Equal("database", alert.GetProperty("block").GetProperty("kind").GetString());
    }

    [Fact]
    public async Task DispatchAsync_TeamDeletedAfterTheMessageWasQueued_SkipsItBecauseTheTeamIsGone()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var team = _teams.Add("DBAs", _databasesTeam);
        await AddWebhookAsync(database, channel => channel with { TeamId = team });
        var (alerts, incidents) = Stores(database);
        await alerts.InsertAsync(
            Alert(AlertSubject.Database("microsoft.sql_server pg-main"), AlertSeverity.Critical),
            default);

        _teams.Remove(team);
        _clock.Advance(TimeSpan.FromMinutes(2));
        await RunAsync(database);

        Assert.Empty(_webhooks.Received);
        var message = Assert.Single(await MessagesAsync(database, incidents));
        Assert.Equal((DeliveryState.Skipped, ChannelAudience.TeamGone), (message.State, message.SkipReason));
    }

    [Fact]
    public async Task DispatchAsync_WarningInQuietHours_WaitsUntilTheyEnd()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        await AddWebhookAsync(database, channel => channel with { Quiet = Quiet("UTC") });
        var (alerts, _) = Stores(database);
        await alerts.InsertAsync(Alert(AlertSubject.Service("payments"), AlertSeverity.Warning), default);

        _clock.Advance(TimeSpan.FromMinutes(5));
        await RunAsync(database);
        var duringTheNight = _webhooks.Received.Count;
        _clock.SetUtcNow(new DateTimeOffset(2026, 12, 8, 7, 0, 0, TimeSpan.Zero));
        await RunAsync(database);

        Assert.Equal((0, 1), (duringTheNight, _webhooks.Received.Count));
    }

    [Fact]
    public async Task DispatchAsync_CriticalInQuietHours_GoesAfterItsWait()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        await AddWebhookAsync(database, channel => channel with { Quiet = Quiet("UTC") });
        var (alerts, _) = Stores(database);
        await alerts.InsertAsync(Alert(AlertSubject.Service("payments"), AlertSeverity.Critical), default);

        _clock.Advance(TimeSpan.FromMinutes(2));
        await RunAsync(database);

        Assert.Single(_webhooks.Received);
    }

    [Fact]
    public async Task InsertAsync_PersonFollowingOneService_QueuesOnlyItsIncident()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var person = _people.Add("ana@example.com", ReadScope.Everything);
        var personal = Personal(database);
        await personal.SaveAsync(person, PersonalChoices.Defaults with { Enabled = true, Quiet = null }, default);
        await personal.FollowAsync(
            person,
            new FollowedBlock(AlertBlockKind.Service, "production", "payments"),
            ReadScope.Everything,
            default);
        var (alerts, incidents) = Stores(database);

        await alerts.InsertAsync(Alert(AlertSubject.Service("orders"), AlertSeverity.Critical), default);
        var unfollowed = await MessagesAsync(database, incidents, person);
        await alerts.InsertAsync(Alert(AlertSubject.Service("payments"), AlertSeverity.Critical), default);

        Assert.Empty(unfollowed);
        var message = Assert.Single(await MessagesAsync(database, incidents, person));
        Assert.Equal("Ana (My notifications)", message.ChannelName);
    }

    [Fact]
    public async Task FollowAsync_ThingThePersonCannotSee_IsRefused()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var person = _people.Add("ana@example.com", _databasesTeam);

        var followed = await Personal(database).FollowAsync(
            person,
            new FollowedBlock(AlertBlockKind.Service, "production", "payments"),
            _databasesTeam,
            default);

        Assert.False(followed);
        Assert.Empty(await new FollowStore(database).ListAsync(person, default));
    }

    [Fact]
    public async Task DispatchAsync_AccountSwitchedOffAfterTheMessageWasQueued_SkipsIt()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var person = _people.Add("ana@example.com", ReadScope.Everything);
        await Personal(database).SaveAsync(
            person,
            PersonalChoices.Defaults with { Enabled = true, About = NotifyAbout.Everything, Quiet = null },
            default);
        var (alerts, incidents) = Stores(database);
        await alerts.InsertAsync(Alert(AlertSubject.Service("payments"), AlertSeverity.Critical), default);

        _people.SwitchOff(person);
        _clock.Advance(TimeSpan.FromMinutes(2));
        await RunAsync(database);

        var message = Assert.Single(await MessagesAsync(database, incidents, person));
        Assert.Equal((DeliveryState.Skipped, ChannelAudience.AccountOff), (message.State, message.SkipReason));
    }

    [Fact]
    public async Task ListMessagesOfIncidentAsync_PersonsOwnChannel_IsListedOnlyForThem()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var person = _people.Add("ana@example.com", ReadScope.Everything);
        await Personal(database).SaveAsync(
            person,
            PersonalChoices.Defaults with { Enabled = true, About = NotifyAbout.Everything, Quiet = null },
            default);
        var (alerts, incidents) = Stores(database);
        await alerts.InsertAsync(Alert(AlertSubject.Service("payments"), AlertSeverity.Critical), default);

        var forThem = await MessagesAsync(database, incidents, person);
        var forOthers = await MessagesAsync(database, incidents, Guid.CreateVersion7());
        var forNobody = await MessagesAsync(database, incidents, null);

        Assert.Single(forThem);
        Assert.Empty(forOthers);
        Assert.Empty(forNobody);
    }

    [Fact]
    public async Task GetAsync_BeforeTheFirstSave_IsTheDefaults()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);

        var choices = await Personal(database).GetAsync(Guid.CreateVersion7(), default);

        Assert.Equal(PersonalChoices.Defaults, choices);
        Assert.Equal(new TimeOnly(22, 0), choices.Quiet!.From);
    }

    [Fact]
    public async Task SaveAsync_FirstSave_CreatesAPerIncidentEmailChannelNotListedOnTheNotificationsScreen()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var person = _people.Add("ana@example.com", ReadScope.Everything);
        var store = new ChannelStore(database);

        await Personal(database).SaveAsync(person, PersonalChoices.Defaults with { Enabled = true }, default);

        var owned = await store.FindOwnedAsync(person, default);
        Assert.NotNull(owned);
        Assert.Equal(
            (ChannelKind.Email, ChannelSendMode.Incident, 2, 5, 4, true),
            (owned.Kind, owned.Send, owned.WaitCriticalMinutes, owned.WaitWarningMinutes, owned.RemindHours,
                owned.OnlyFollowed));
        Assert.Empty(await store.ListAsync(default));
        Assert.Equal(1, await store.CountPersonalOnAsync(default));
    }

    public void Dispose() => _webhooks.Dispose();

    private static QuietHours Quiet(string zone) => new(new TimeOnly(22, 0), new TimeOnly(7, 0), zone, false);

    // The messages of every incident, as the person sees them; everyone else's own channels are left out.
    private static async Task<IReadOnlyList<Delivery>> MessagesAsync(
        NpgsqlDataSource database,
        IncidentStore incidents,
        Guid? viewer = null)
    {
        var page = await incidents.ListPageAsync(
            new IncidentListQuery(_night.AddDays(-1), _night.AddDays(2), 50),
            default);
        var deliveries = new DeliveryStore(database);
        var messages = new List<Delivery>();

        foreach (var incident in page.Items)
        {
            messages.AddRange(await deliveries.ListMessagesOfIncidentAsync(incident.Id, viewer, default));
        }

        return messages;
    }

    private ChannelRouting Routing(NpgsqlDataSource database) => new(database, _teams, _people, _clock);

    private PersonalChannels Personal(NpgsqlDataSource database) => new(
        new ChannelStore(database),
        new FollowStore(database),
        Routing(database),
        _clock,
        _people);

    private (AlertStore Alerts, IncidentStore Incidents) Stores(NpgsqlDataSource database)
    {
        var alerts = new AlertStore(database, Grouping(), Routing(database));

        return (alerts, new IncidentStore(database, alerts));
    }

    private static IncidentGrouping Grouping() => new(
        null,
        new TestOptionsMonitor<AlertingOptions>(new AlertingOptions()),
        NullLogger<IncidentGrouping>.Instance);

    private AlertState Alert(AlertSubject subject, AlertSeverity severity)
    {
        var now = _clock.GetUtcNow();

        return new AlertState(
            Guid.CreateVersion7(),
            subject.Kind == AlertBlockKind.Database ? "db-blocking" : AlertRules.ErrorRate,
            "production",
            subject,
            severity,
            0.2,
            0.2,
            0.05,
            TimeSpan.FromMinutes(5),
            now,
            now,
            null);
    }

    // A webhook per incident: Critical after 2 minutes, Warning after 5.
    private async Task AddWebhookAsync(
        NpgsqlDataSource database,
        Func<NotificationChannel, NotificationChannel> shape)
    {
        var url = new WebhookUrlProtector(_keys).Protect(new Uri("https://hooks.example.com/ops"));
        var channel = Channels.Webhook("ops") with
        {
            WebhookUrlProtected = url,
            Send = ChannelSendMode.Incident,
            WaitCriticalMinutes = 2,
            WaitWarningMinutes = 5,
        };

        await new ChannelStore(database).InsertAsync(shape(channel), CancellationToken.None);
    }

    // One dispatch run as the background service does it: the sweep, then the messages due.
    private async Task RunAsync(NpgsqlDataSource database)
    {
        var options = new TestOptionsMonitor<AlertingOptions>(new AlertingOptions
        {
            PublicUrl = "https://veyra.example.com",
        });
        var routing = Routing(database);
        var dispatcher = new NotificationDispatcher(
            new DeliveryStore(database),
            new ChannelSender(
                new WebhookSender(_webhooks, options),
                new EmailSender(options),
                new WebhookUrlProtector(_keys)),
            options,
            _clock,
            NullLogger<NotificationDispatcher>.Instance,
            new IncidentSweep(database, Grouping(), routing),
            routing);

        await dispatcher.SweepAsync(default);
        await dispatcher.DispatchAsync(default);
    }

    private sealed class FakeTeams : ITeamAudiences
    {
        private readonly Dictionary<Guid, TeamAudience> _teams = [];

        public long Version { get; private set; }

        public Guid Add(string name, ReadScope scope)
        {
            var id = Guid.CreateVersion7();
            _teams[id] = new TeamAudience(id, name, scope, MayViewAlerts: true);
            Version++;

            return id;
        }

        public void Remove(Guid id)
        {
            _teams.Remove(id);
            Version++;
        }

        public Task<TeamAudience?> FindAsync(Guid teamId, CancellationToken cancellationToken) =>
            Task.FromResult(_teams.GetValueOrDefault(teamId));
    }

    private sealed class FakePeople : IPeopleAudiences
    {
        private readonly Dictionary<Guid, PersonAudience> _people = [];

        public Guid Add(string email, ReadScope scope)
        {
            var id = Guid.CreateVersion7();
            _people[id] = new PersonAudience(id, email, "Ana", null, true, scope, MayViewAlerts: true);

            return id;
        }

        public void SwitchOff(Guid id) => _people[id] = _people[id] with { Enabled = false };

        public Task<PersonAudience?> FindAsync(Guid userId, CancellationToken cancellationToken) =>
            Task.FromResult(_people.GetValueOrDefault(userId));
    }
}
