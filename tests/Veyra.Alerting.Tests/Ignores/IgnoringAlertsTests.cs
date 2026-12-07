using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.ErrorRates;
using Veyra.Alerting.Ignores;
using Veyra.Alerting.MetricRules;
using Veyra.Alerting.Notifications;
using Veyra.Alerting.Tests.ErrorRates;
using Veyra.Alerting.Tests.MetricRules;
using Veyra.Alerting.Tests.Notifications;
using Veyra.Core.Alerts;
using Veyra.Core.Metrics.Health;
using Veyra.Testing;

namespace Veyra.Alerting.Tests.Ignores;

[Collection(PostgresGroup.Name)]
public class IgnoringAlertsTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _noon = new(2026, 11, 27, 12, 0, 0, TimeSpan.Zero);

    private readonly FakeTimeProvider _clock = new(_noon);
    private readonly FakeMetricHealth _health = new();

    [Fact]
    public async Task RunAsync_IgnoredLine_OpensNoAlertButOtherLinesStillDo()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var ignores = Ignores(database);
        await ignores.IgnoreAsync(Ignore(AlertSubject.Host("web-01", "/boot")), CancellationToken.None);
        _health.Disks =
        [
            new DiskHealth("web-01", "production", "/boot", 96, 100, 0.96, null),
            new DiskHealth("web-01", "production", "/", 96, 100, 0.96, null),
        ];

        await Run(database, ignores).RunAsync(CancellationToken.None);

        var open = await new AlertStore(database).ListAsync(_noon, CancellationToken.None);
        Assert.Equal(["/"], open.Select(alert => alert.Subject.Part));
    }

    [Fact]
    public async Task IgnoreAsync_OpenAlertsItCovers_EndAsIgnoredWithoutAResolvedMessage()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var store = new AlertStore(database);
        await new ChannelStore(database).InsertAsync(Channels.Webhook("all"), CancellationToken.None);
        var boot = await OpenAsync(store, AlertSubject.Host("web-01", "/boot"));
        var root = await OpenAsync(store, AlertSubject.Host("web-01", "/"));
        var other = await OpenAsync(store, AlertSubject.Host("web-02", "/"));

        await Ignores(database).IgnoreAsync(Ignore(AlertSubject.Host("web-01")), CancellationToken.None);

        Assert.Equal([other.Id], (await store.ListOpenAsync(AlertRules.DiskSpace, default)).Select(alert => alert.Id));

        foreach (var ended in new[] { boot, root })
        {
            var events = await store.ListEventsAsync(ended.Id, CancellationToken.None);
            Assert.Equal([AlertEventKind.Opened, AlertEventKind.Ignored], events.Select(change => change.Kind));
            Assert.Equal("Ana", events[^1].By);
            Assert.Equal(_noon, (await store.GetAsync(ended.Id, default))!.ResolvedAt);

            // Only the message that it opened: nothing was fixed, so nothing says it was.
            Assert.Single(await new DeliveryStore(database).ListForAlertAsync(ended.Id, null, default));
        }
    }

    [Fact]
    public async Task RunAsync_AfterTheIgnoreEnds_OpensTheAlertAgain()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var ignores = Ignores(database);
        await ignores.IgnoreAsync(
            Ignore(AlertSubject.Host("web-01")) with { Until = _noon.AddHours(1) },
            CancellationToken.None);
        _health.Disks = [new DiskHealth("web-01", "production", "/", 96, 100, 0.96, null)];
        var run = Run(database, ignores);

        await run.RunAsync(CancellationToken.None);
        Assert.Empty(await new AlertStore(database).ListOpenAsync(AlertRules.DiskSpace, default));

        _clock.Advance(TimeSpan.FromHours(1));
        await run.RunAsync(CancellationToken.None);

        Assert.Single(await new AlertStore(database).ListOpenAsync(AlertRules.DiskSpace, default));
        Assert.Empty(await ignores.ListAsync(null, null, null, CancellationToken.None));
    }

    [Fact]
    public async Task StopAsync_RemovesTheIgnoreSoTheNextRunJudgesTheLine()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var ignores = Ignores(database);
        var ignore = await ignores.IgnoreAsync(Ignore(AlertSubject.Host("web-01")), CancellationToken.None);
        _health.Disks = [new DiskHealth("web-01", "production", "/", 96, 100, 0.96, null)];

        Assert.True(await ignores.StopAsync(ignore.Id, CancellationToken.None));
        await Run(database, ignores).RunAsync(CancellationToken.None);

        Assert.Single(await new AlertStore(database).ListOpenAsync(AlertRules.DiskSpace, default));
    }

    private static async Task<AlertState> OpenAsync(AlertStore store, AlertSubject subject)
    {
        var alert = new AlertState(
            Guid.CreateVersion7(),
            AlertRules.DiskSpace,
            "production",
            subject,
            AlertSeverity.Warning,
            0.92,
            0.92,
            0.9,
            TimeSpan.FromMinutes(5),
            _noon.AddHours(-1),
            _noon.AddHours(-1),
            null);
        await store.InsertAsync(alert, CancellationToken.None);

        return alert;
    }

    private static AlertIgnore Ignore(AlertSubject subject) => new(
        Guid.CreateVersion7(),
        AlertRules.DiskSpace,
        subject.Kind,
        subject.Name,
        subject.Part,
        null,
        _noon,
        null,
        "Ana");

    private AlertIgnores Ignores(NpgsqlDataSource database) =>
        new(new AlertIgnoreStore(database), new AlertStore(database), _clock);

    private AlertRuleRun Run(NpgsqlDataSource database, AlertIgnores ignores)
    {
        var settings = new TestOptionsMonitor<AlertingOptions>(new AlertingOptions());
        var store = new AlertStore(database);
        var transitions = new AlertTransitions(store, NullLogger<AlertTransitions>.Instance, ignores);

        return new AlertRuleRun(
            store,
            new ErrorRateEvaluator(new FakeLogRates(), store, transitions, settings, _clock),
            new MetricRuleEvaluator(_health, store, transitions, settings, _clock),
            settings,
            _clock,
            ignores);
    }
}
