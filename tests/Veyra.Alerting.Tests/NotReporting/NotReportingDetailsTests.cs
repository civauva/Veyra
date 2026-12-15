using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.LogRules;
using Veyra.Alerting.Notifications;
using Veyra.Alerting.Tests.AgentLoss;
using Veyra.Alerting.Tests.MetricRules;
using Veyra.Core.Agents;
using Veyra.Core.Alerts;
using Veyra.Core.Telemetry;
using Veyra.Testing;

namespace Veyra.Alerting.Tests.NotReporting;

/// <summary>What the page of a not-reporting alert says about why the block went silent (VEY-249).</summary>
[Collection(PostgresGroup.Name)]
public class NotReportingDetailsTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _now = new(2026, 12, 15, 10, 47, 0, TimeSpan.Zero);

    private static readonly TelemetryBlock _sql01 = TelemetryBlock.Database("microsoft.sql_server", "sql01");

    private readonly FakeTimeProvider _clock = new(_now);

    private readonly FakeMetricBlocks _blocks = new();

    private readonly List<DatabaseServerStatus> _servers = [];

    [Fact]
    public async Task BuildAsync_ServerUnreachable_SaysTheLastFiguresTheReasonAndTheAgent()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _blocks.Add(_sql01, _now.AddMinutes(-5));
        _servers.Add(Server(_sql01, DatabaseServerReach.Unreachable, "dial tcp 10.0.0.5:1433: connection refused"));
        var alert = await OpenAsync(database, AlertSubject.Database(_sql01.Name));

        var silence = (await Builder(database).BuildAsync(alert.Id, CancellationToken.None))!.Silence!;

        Assert.Equal(_now.AddMinutes(-5), silence.LastFiguresAt);
        Assert.Equal("unreachable", silence.Cause);
        Assert.Equal("dial tcp 10.0.0.5:1433: connection refused", silence.Detail);
        Assert.Equal(("Company network", (DateTimeOffset?)_now.AddSeconds(-20)), (silence.Agent, silence.AgentLastSeenAt));
        Assert.Empty(silence.Servers);
    }

    [Fact]
    public async Task BuildAsync_AgentStoppedOnItsHost_NamesTheServersItReads()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var sql02 = TelemetryBlock.Database("microsoft.sql_server", "sql02");
        _servers.Add(Server(_sql01, DatabaseServerReach.AgentOffline, null));
        _servers.Add(Server(sql02, DatabaseServerReach.AgentOffline, null));
        var alert = await OpenAsync(database, AlertSubject.Host("sqlprod-agent"));

        var silence = (await Builder(database).BuildAsync(alert.Id, CancellationToken.None))!.Silence!;

        Assert.Equal("agent-stopped", silence.Cause);
        Assert.Equal([_sql01.Name, sql02.Name], silence.Servers);
        Assert.Equal("Company network", silence.Agent);
    }

    [Fact]
    public async Task BuildAsync_HostWithoutAgent_SaysOnlyWhenItsFiguresStopped()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _blocks.Add(new TelemetryBlock(AlertBlockKind.Host, "web-01"), _now.AddMinutes(-7));
        var alert = await OpenAsync(database, AlertSubject.Host("web-01"));

        var silence = (await Builder(database).BuildAsync(alert.Id, CancellationToken.None))!.Silence!;

        Assert.Equal(("no-figures", (DateTimeOffset?)_now.AddMinutes(-7)), (silence.Cause, silence.LastFiguresAt));
        Assert.Null(silence.Agent);
    }

    [Fact]
    public async Task BuildAsync_OtherRule_HasNoSilence()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var alert = await OpenAsync(database, AlertSubject.Host("web-01"), AlertRules.DiskSpace);

        Assert.Null((await Builder(database).BuildAsync(alert.Id, CancellationToken.None))!.Silence);
    }

    private static DatabaseServerStatus Server(TelemetryBlock block, DatabaseServerReach reach, string? detail) => new(
        block,
        "Company network",
        "sqlprod-agent",
        _now.AddSeconds(-20),
        reach,
        detail,
        _now.AddDays(-30),
        "production");

    private static async Task<AlertState> OpenAsync(
        NpgsqlDataSource database,
        AlertSubject subject,
        string rule = AlertRules.NotReporting)
    {
        var alert = new AlertState(
            Guid.CreateVersion7(_now),
            rule,
            "production",
            subject,
            AlertSeverity.Critical,
            5,
            5,
            5,
            TimeSpan.FromMinutes(5),
            _now,
            _now,
            null);

        await new AlertStore(database).InsertAsync(alert, CancellationToken.None);

        return alert;
    }

    private AlertDetailsBuilder Builder(NpgsqlDataSource database) => new(
        new AlertStore(database),
        new DeliveryStore(database),
        new FakeAgentLogs(),
        new FakeMetricHealth(),
        new TestOptionsMonitor<AlertingOptions>(new AlertingOptions()),
        _clock,
        new LogRuleStore(database),
        blocks: _blocks,
        servers: new FakeServers(_servers));

    private sealed class FakeServers(List<DatabaseServerStatus> items) : IDatabaseServerStatuses
    {
        public Task<IReadOnlyList<DatabaseServerStatus>> ListAsync(CancellationToken cancellationToken) =>
            Task.FromResult<IReadOnlyList<DatabaseServerStatus>>(items.ToList());
    }
}
