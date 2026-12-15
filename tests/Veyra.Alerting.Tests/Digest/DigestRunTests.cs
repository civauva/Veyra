using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.Digest;
using Veyra.Alerting.Issues;
using Veyra.Alerting.Notifications;
using Veyra.Alerting.NPlusOne;
using Veyra.Alerting.Tests.MetricRules;
using Veyra.Alerting.Tests.Notifications;
using Veyra.Core.Alerts;
using Veyra.Core.Jobs;
using Veyra.Core.Metrics.Health;
using Veyra.Core.Telemetry;
using Veyra.Core.Topology;
using Veyra.Core.Traces;
using Veyra.Testing;

namespace Veyra.Alerting.Tests.Digest;

/// <summary>The weekly digest is built once, queued for the email channels that want it, and sent (VEY-101).</summary>
[Collection(PostgresGroup.Name)]
public class DigestRunTests(PostgresFixture postgres)
{
    // Monday 30 November 2026, five minutes after the digest's default hour.
    private static readonly DateTimeOffset _due = new(2026, 11, 30, 8, 5, 0, TimeSpan.Zero);

    private readonly FakeTimeProvider _clock = new(_due);

    [Fact]
    public async Task ClaimDueAsync_DigestClaimedTooOftenWithoutEverSettling_FailsItForGood()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        await AddAsync(database, Channels.Email("Team") with { SendDigest = true });
        await Run(database).RunAsync(default);
        var store = new DigestStore(database);

        for (var attempt = 1; attempt < DeliveryStore.MaxAttempts; attempt++)
        {
            var at = _due.AddDays(attempt);
            Assert.Single(await store.ClaimDueAsync(at, 10, at, default));
        }

        var claimed = await store.ClaimDueAsync(_due.AddDays(30), 10, _due.AddDays(30), default);

        Assert.Empty(claimed);
        var delivery = Assert.Single(await store.ListDeliveriesAsync(_due.AddMinutes(-5), default));
        Assert.Equal(DeliveryState.Failed, delivery.State);
        Assert.Equal(DeliveryStore.TooManyAttempts, delivery.LastError);
    }

    [Fact]
    public async Task RunAsync_Due_QueuesOneDigestForEachEmailChannelThatWantsIt_EvenFromTwoInstances()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var wants = await AddAsync(database, Channels.Email("Team") with { SendDigest = true });
        await AddAsync(database, Channels.Email("On-call"));
        await AddAsync(database, Channels.Email("Old team") with { SendDigest = true, Enabled = false });
        await AddAsync(database, Channels.Webhook("Chat"));

        await Run(database).RunAsync(default);
        await Run(database).RunAsync(default);

        var delivery = Assert.Single(await new DigestStore(database).ListDeliveriesAsync(_due.AddMinutes(-5), default));
        Assert.Equal(wants.Id, delivery.ChannelId);

        // No email server is set up in this test, so the first try fails and waits for the next.
        Assert.Equal(
            (DeliveryState.Pending, 1, _clock.GetUtcNow() + NotificationDispatcher.RetryDelays[0]),
            (delivery.State, delivery.Attempts, delivery.NextAttemptAt));
        Assert.Contains("VEYRA_SMTP_HOST", delivery.LastError, StringComparison.Ordinal);
    }

    [Fact]
    public async Task BuildAsync_SpeedAndHostsAndDatabases_KeepWhatMattersWithTheWeekBefore()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var week = new DigestWeek(_due.AddDays(-7), _due);
        var calls = new FakeCallCounts();
        calls.Windows[week.From] =
        [
            new CallCount("production", "orders-api", CallTargetKind.Inbound, "", 500, 5, 1_800),
            new CallCount("production", "rare-api", CallTargetKind.Inbound, "", 10, 0, 9_000),
            new CallCount("production", "orders-api", CallTargetKind.Database, "postgresql pg-01", 900, 0, 40),
        ];
        calls.Windows[week.From.AddDays(-7)] =
            [new CallCount("production", "orders-api", CallTargetKind.Inbound, "", 400, 0, 1_200)];
        var health = new FakeMetricHealth
        {
            Disks =
            [
                new DiskHealth("web-01", "production", "/data", 81, 100, 0.81, 23),
                new DiskHealth("web-02", "production", "/", 40, 100, 0.40, null),
            ],
            Databases =
            [
                new DatabaseHealth(
                    TelemetryBlock.Database("microsoft.sql_server", "sql-01"),
                    "production",
                    null,
                    null,
                    null,
                    null,
                    [
                        new DatabasePartHealth("orders", null, null, 9 * 86_400),
                        new DatabasePartHealth("tempdb", null, null, 9 * 86_400),
                        new DatabasePartHealth("billing", null, null, 3_600),
                    ],
                    []),
            ],
        };
        health.SlowRoutes["orders-api"] = new SlowRoute("GET", "/orders/{id}", 2.4, 3_200);
        var sql01 = TelemetryBlock.Database("microsoft.sql_server", "sql-01");
        health.Waits = [new DatabaseWaits(sql01, "production", 600, [new WaitTotal("LCK_M_X", "Waiting for a lock", 600)])];
        health.LateJobs = [new LateAgentJob(sql01, "production", "Nightly ETL")];
        var findings = new NPlusOneFindingStore(database);
        await findings.RecordAsync(
            "production",
            "orders-api",
            [
                new RouteCall(
                    "/orders",
                    "GET",
                    RouteCallKind.Database,
                    "SELECT items",
                    RouteRequests: 40,
                    Requests: 12,
                    Calls: 360,
                    MostPerRequest: 30,
                    Total: TimeSpan.FromSeconds(3),
                    P95: TimeSpan.FromMilliseconds(4)),
            ],
            week.From.AddDays(2),
            default);
        var options = new AlertingOptions();
        options.DatabaseBackupAge.IgnoredDatabases = "tempdb";

        var facts = await new DigestBuilder(
            new AlertStore(database),
            new IssueStore(database, TimeProvider.System),
            new TestOptionsMonitor<AlertingOptions>(options),
            nPlusOnes: findings,
            calls: calls,
            health: health).BuildAsync(week, default);

        // A service with few requests is left out; a database the backup rule ignores is too (VEY-123).
        var orders = Assert.Single(facts.Speed!.Slowest);
        Assert.Equal(
            ("orders-api", 1_800d, (double?)1_200, 500L),
            (orders.Service, orders.P95Milliseconds, orders.PreviousP95Milliseconds, orders.Requests));
        Assert.Equal(1, facts.Speed.NPlusOnes.Found);
        Assert.Equal("web-01", Assert.Single(facts.Infrastructure!.Disks).Host);
        var backup = Assert.Single(facts.Infrastructure.Backups);
        Assert.Equal(("sql-01", "orders"), (backup.Server, backup.Database));

        // Each slow service's slowest route with enough requests, among all its routes, over the week.
        Assert.Equal(new DigestRoute("GET", "/orders/{id}", 2_400, 3_200), orders.SlowestRoute);
        Assert.Equal([("orders-api", "production", week.From, week.To, DigestBuilder.LeastRequests)], health.RouteReads);
        Assert.Equal(sql01, Assert.Single(facts.Infrastructure.Waits).Server);
        Assert.Equal("Nightly ETL", Assert.Single(facts.LateJobs!).Job);
    }

    [Fact]
    public async Task RunAsync_NoChannelWantsIt_BuildsNothing()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        await AddAsync(database, Channels.Email("On-call"));

        await Run(database).RunAsync(default);

        Assert.Null(await new DigestStore(database).GetAsync(_due.AddMinutes(-5), default));
    }

    [Fact]
    public async Task RunAsync_NotDue_QueuesNothing()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        await AddAsync(database, Channels.Email("Team") with { SendDigest = true });
        _clock.SetUtcNow(_due.AddDays(3));

        await Run(database).RunAsync(default);

        Assert.Empty(await new DigestStore(database).ListDeliveriesAsync(_due.AddMinutes(-5), default));
    }

    [Fact]
    public async Task BuildAsync_CountsTheWeeksAlertsAndJobs()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var week = new DigestWeek(_due.AddDays(-7), _due);
        await AlertAsync(database, opened: week.From.AddDays(-2), resolved: week.From.AddDays(1));
        await AlertAsync(database, opened: week.From.AddDays(2), resolved: null);
        await AlertAsync(database, opened: week.From.AddDays(-9), resolved: week.From.AddDays(-8));
        var jobs = new FakeJobRuns();

        var facts = await Builder(database, jobs).BuildAsync(week, default);

        Assert.Equal([new DigestAlertCount("production", 1, 1, 1)], facts.Alerts);
        Assert.Equal(week.From.AddDays(2), Assert.Single(facts.LongestOpen).OpenedAt);
        Assert.Equal(new JobQuery(week.From, week.To), jobs.Asked);
        Assert.Null(facts.Usage);
    }

    private DigestRun Run(NpgsqlDataSource database) => new(
        new DigestStore(database),
        Builder(database, new FakeJobRuns()),
        new EmailSender(new TestOptionsMonitor<AlertingOptions>(new AlertingOptions())),
        new TestOptionsMonitor<AlertingOptions>(new AlertingOptions()),
        _clock,
        NullLogger<DigestRun>.Instance);

    private static DigestBuilder Builder(NpgsqlDataSource database, IJobRuns jobs) =>
        new(
            new AlertStore(database),
            new IssueStore(database, TimeProvider.System),
            new TestOptionsMonitor<AlertingOptions>(new AlertingOptions()),
            jobs);

    private static async Task<NotificationChannel> AddAsync(NpgsqlDataSource database, NotificationChannel channel) =>
        await new ChannelStore(database).InsertAsync(channel, CancellationToken.None);

    private static async Task AlertAsync(NpgsqlDataSource database, DateTimeOffset opened, DateTimeOffset? resolved)
    {
        var store = new AlertStore(database);
        var alert = new AlertState(
            Guid.CreateVersion7(),
            AlertRules.ErrorRate,
            "production",
            AlertSubject.Service($"orders-{Guid.NewGuid():N}"),
            AlertSeverity.Critical,
            0.2,
            0.2,
            0.05,
            TimeSpan.FromMinutes(5),
            opened,
            opened,
            null);

        await store.InsertAsync(alert, CancellationToken.None);

        if (resolved is { } at)
        {
            await store.ResolveAsync(alert.Id, 0.01, at, CancellationToken.None);
        }
    }

    private sealed class FakeJobRuns : IJobRuns
    {
        public JobQuery? Asked { get; private set; }

        public Task<IReadOnlyList<JobSummary>> SummarizeAsync(JobQuery query, CancellationToken cancellationToken)
        {
            Asked = query;

            return Task.FromResult<IReadOnlyList<JobSummary>>([]);
        }

        public Task<IReadOnlyList<JobRun>> ListRunsAsync(
            JobKey job,
            DateTimeOffset periodStart,
            DateTimeOffset periodEnd,
            bool failedOnly,
            int limit,
            CancellationToken cancellationToken) => throw new NotSupportedException();

        public Task<IReadOnlyList<JobDuration>> ListDurationsAsync(
            JobKey job,
            DateTimeOffset periodStart,
            DateTimeOffset periodEnd,
            int limit,
            CancellationToken cancellationToken) => throw new NotSupportedException();
    }
}
