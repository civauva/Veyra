using Veyra.Core.Metrics;
using Veyra.Core.Telemetry;
using Veyra.Query.Metrics;

namespace Veyra.Query.Tests.Metrics;

/// <summary>The week's reads of the database servers, for the weekly digest (VEY-123).</summary>
public class WeekHealthTests
{
    private static readonly DateTimeOffset _from = new(2026, 11, 30, 0, 0, 0, TimeSpan.Zero);

    private static readonly DateTimeOffset _to = _from.AddDays(7);

    private static readonly TelemetryBlock _prod = TelemetryBlock.Database("microsoft.sql_server", "sql-prod-01");

    private static readonly TelemetryBlock _test = TelemetryBlock.Database("microsoft.sql_server", "sql-test-01");

    private readonly FakeMetricSearch _store = new();

    [Fact]
    public async Task ListTopWaitsAsync_SqlServers_RankTheirTypesByTimeWaitedInTheWeek()
    {
        // Running totals in seconds, read once an hour for ten hours: locks rose 100 an hour, disk reads 10, and an
        // idle background wait far more, which says nothing about the server.
        Waits(_prod, "LCK_M_X", hour => 5_000 + (100 * hour));
        Waits(_prod, "PAGEIOLATCH_SH", hour => 200 + (10 * hour));
        Waits(_prod, "SLEEP_TASK", hour => 90_000 * hour);
        Waits(_test, "CXPACKET", hour => 50 * hour);

        var servers = await new MetricHealth(_store).ListTopWaitsAsync(_from, _to, 2, default);

        Assert.Equal([_prod, _test], servers.Select(one => one.Server));
        var prod = servers[0];
        Assert.Equal("production", prod.Environment);
        Assert.Equal(990, prod.Seconds, 6);
        Assert.Equal(
            [("LCK_M_X", 900d), ("PAGEIOLATCH_SH", 90d)],
            prod.Top.Select(wait => (wait.Type, wait.Seconds)));
        Assert.False(string.IsNullOrWhiteSpace(prod.Top[0].Words));
    }

    [Fact]
    public async Task ListTopWaitsAsync_NoWaits_IsEmpty()
    {
        Assert.Empty(await new MetricHealth(_store).ListTopWaitsAsync(_from, _to, 3, default));
    }

    [Fact]
    public async Task ListLateJobsAsync_JobLateOnceInTheWeek_IsListedWithItsServer()
    {
        // The receiver says 1 while a job is 15 minutes or more past its schedule and not running.
        Gauge(_prod, "sqlserver.agent.job.late", "Nightly ETL", hour => hour == 4 ? 1 : 0);
        Gauge(_prod, "sqlserver.agent.job.late", "Purge sessions", _ => 0);
        Gauge(_test, "sqlserver.agent.job.late", "Rebuild indexes", hour => hour >= 8 ? 1 : 0);

        var late = await new MetricHealth(_store).ListLateJobsAsync(_from, _to, default);

        Assert.Equal(
            [(_prod, "Nightly ETL"), (_test, "Rebuild indexes")],
            late.Select(job => (job.Server, job.Job)));
        Assert.Equal("production", late[0].Environment);
    }

    [Fact]
    public async Task ListLateJobsAsync_LateOnlyBeforeTheWeek_IsNotListed()
    {
        // The read starts a bucket early, for a baseline; a job late in that hour was late in the week before.
        Add(_prod, "sqlserver.agent.job.late", MetricKind.Gauge, ("job_name", "Nightly ETL"), _ => 1, _from.AddHours(-1), 1);

        Assert.Empty(await new MetricHealth(_store).ListLateJobsAsync(_from, _to, default));
    }

    [Fact]
    public async Task ListTopWaitsAsync_WaitsBeforeTheWeek_AreNotCounted()
    {
        // 1,000 seconds waited between the hour before the week and its first hour, then 10 in the week.
        Add(_prod, "sqlserver.os.wait.duration", MetricKind.Sum, ("wait.type", "LCK_M_X"), hour => hour switch
        {
            0 => 0,
            1 => 1_000,
            _ => 1_010,
        }, _from.AddHours(-2), 3);

        var prod = Assert.Single(await new MetricHealth(_store).ListTopWaitsAsync(_from, _to, 3, default));

        Assert.Equal(10, prod.Seconds, 6);
    }

    private void Waits(TelemetryBlock server, string type, Func<int, double> totalAtHour) =>
        Add(server, "sqlserver.os.wait.duration", MetricKind.Sum, ("wait.type", type), totalAtHour);

    private void Gauge(TelemetryBlock server, string name, string job, Func<int, double> valueAtHour) =>
        Add(server, name, MetricKind.Gauge, ("job_name", job), valueAtHour);

    private void Add(
        TelemetryBlock server,
        string name,
        MetricKind kind,
        (string Key, string Value) attribute,
        Func<int, double> valueAtHour,
        DateTimeOffset? first = null,
        int hours = 10)
    {
        var series = _store.Add(new MetricSeries(
            0,
            name,
            kind,
            "s",
            string.Empty,
            kind == MetricKind.Sum ? MetricTemporality.Cumulative : MetricTemporality.Unspecified,
            kind == MetricKind.Sum,
            null,
            "production",
            null,
            new Dictionary<string, string>(),
            new Dictionary<string, string> { [attribute.Key] = attribute.Value },
            _from.AddDays(-30),
            _to,
            server));

        for (var hour = 0; hour < hours; hour++)
        {
            _store.Point(series, (first ?? _from.AddDays(2)).AddHours(hour), valueAtHour(hour));
        }
    }
}
