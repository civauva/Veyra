using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.Digest;
using Veyra.Alerting.Issues;
using Veyra.Alerting.Notifications;
using Veyra.Alerting.Tests.Notifications;
using Veyra.Core.Alerts;
using Veyra.Core.Jobs;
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
            AlertSeverity.Warning,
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
