using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.NotReporting;
using Veyra.Core.Agents;
using Veyra.Core.Alerts;
using Veyra.Core.Telemetry;
using Veyra.Testing;

namespace Veyra.Alerting.Tests.NotReporting;

/// <summary>The alert on a database server or host that stopped reporting (VEY-249).</summary>
[Collection(PostgresGroup.Name)]
public class NotReportingEvaluatorTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _now = new(2026, 12, 15, 10, 47, 0, TimeSpan.Zero);

    private static readonly TelemetryBlock _sql01 = TelemetryBlock.Database("microsoft.sql_server", "sql01");

    private readonly FakeTimeProvider _clock = new(_now);

    private readonly FakeMetricBlocks _blocks = new();

    private readonly FakeServers _servers = new();

    private readonly SilentBlocks _silent = new();

    [Fact]
    public async Task EvaluateAsync_ServerSilentFiveMinutes_OpensACriticalAlertOnTheServer()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _blocks.Add(_sql01, _now.AddMinutes(-5));
        _servers.Items.Add(Server(DatabaseServerReach.Unreachable));

        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        var alert = Assert.Single(await OpenAsync(database));
        Assert.Equal(AlertSubject.Database(_sql01.Name), alert.Subject);
        Assert.Equal((AlertSeverity.Critical, 5d), (alert.Severity, alert.Value));
        Assert.Equal("production", alert.Environment);
    }

    [Fact]
    public async Task EvaluateAsync_ServerThatRefusesTheLogin_OpensAWarning()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _blocks.Add(_sql01, _now.AddMinutes(-8));
        _servers.Items.Add(Server(DatabaseServerReach.LoginFailed));

        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        Assert.Equal(AlertSeverity.Warning, Assert.Single(await OpenAsync(database)).Severity);
    }

    [Fact]
    public async Task EvaluateAsync_ServerReadByOwnCollector_AlertsOnNoFigures()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _blocks.Add(TelemetryBlock.Database("postgresql", "pg-own"), _now.AddMinutes(-6));

        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        Assert.Equal(
            AlertSubject.Database(TelemetryBlock.Database("postgresql", "pg-own").Name),
            Assert.Single(await OpenAsync(database)).Subject);
    }

    [Fact]
    public async Task EvaluateAsync_HostSilent_OpensACriticalAlertOnTheHost()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _blocks.Add(new TelemetryBlock(AlertBlockKind.Host, "web-01"), _now.AddMinutes(-7));
        _blocks.Add(new TelemetryBlock(AlertBlockKind.Host, "web-02"), _now.AddSeconds(-30));

        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        var alert = Assert.Single(await OpenAsync(database));
        Assert.Equal((AlertSubject.Host("web-01"), 7d), (alert.Subject, alert.Value));
    }

    [Fact]
    public async Task EvaluateAsync_AgentStopped_OpensOneAlertOnItsHostAndNoneOnTheServersItReads()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var sql02 = TelemetryBlock.Database("microsoft.sql_server", "sql02");
        _blocks.Add(_sql01, _now.AddMinutes(-9));
        _blocks.Add(sql02, _now.AddMinutes(-9));
        _servers.Items.Add(Server(DatabaseServerReach.AgentOffline));
        _servers.Items.Add(Server(DatabaseServerReach.AgentOffline) with { Block = sql02 });

        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        var alert = Assert.Single(await OpenAsync(database));
        Assert.Equal((AlertSubject.Host("sqlprod-agent"), AlertSeverity.Critical), (alert.Subject, alert.Severity));
        Assert.True(_silent.Holds(AlertRules.DatabaseBlocking, AlertSubject.Database(sql02.Name, "sales")));
    }

    [Fact]
    public async Task EvaluateAsync_FiguresArriveAgain_ResolvesTheAlertAndStopsHolding()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _blocks.Add(_sql01, _now.AddMinutes(-6));
        await Evaluator(database).EvaluateAsync(CancellationToken.None);
        Assert.True(_silent.Holds(AlertRules.DatabaseBlocking, AlertSubject.Database(_sql01.Name)));

        _blocks.Clear();
        _clock.Advance(TimeSpan.FromMinutes(2));
        _blocks.Add(_sql01, _clock.GetUtcNow().AddSeconds(-15));
        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        Assert.Empty(await OpenAsync(database));
        Assert.False(_silent.Holds(AlertRules.DatabaseBlocking, AlertSubject.Database(_sql01.Name)));
    }

    [Fact]
    public async Task EvaluateAsync_RuleSwitchedOff_OpensNothingAndHoldsNothing()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _blocks.Add(_sql01, _now.AddMinutes(-6));
        var options = new AlertingOptions();
        options.NotReporting.Enabled = false;

        await Evaluator(database, options).EvaluateAsync(CancellationToken.None);

        Assert.Empty(await OpenAsync(database));
        Assert.False(_silent.Holds(AlertRules.DatabaseBlocking, AlertSubject.Database(_sql01.Name)));
    }

    [Fact]
    public async Task ApplyAsync_OtherRuleClearsOnASilentServer_KeepsItsAlertOpen()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _blocks.Add(_sql01, _now.AddMinutes(-6));
        await Evaluator(database).EvaluateAsync(CancellationToken.None);
        var transitions = Transitions(database);
        var subject = AlertSubject.Database(_sql01.Name);
        var opened = new RuleVerdict(
            AlertRules.DatabaseBlocking,
            "production",
            subject,
            AlertSeverity.Warning,
            40,
            30,
            TimeSpan.FromMinutes(1));
        await transitions.ApplyAsync(opened, null, _now, CancellationToken.None);
        var open = Assert.Single(await new AlertStore(database).ListOpenAsync(
            AlertRules.DatabaseBlocking,
            CancellationToken.None));

        await transitions.ApplyAsync(opened with { Severity = null, Value = 0 }, open, _now, CancellationToken.None);

        Assert.Single(await new AlertStore(database).ListOpenAsync(AlertRules.DatabaseBlocking, CancellationToken.None));
    }

    private static DatabaseServerStatus Server(DatabaseServerReach reach) => new(
        _sql01,
        "Company network",
        "sqlprod-agent",
        _now.AddMinutes(-9),
        reach,
        reach == DatabaseServerReach.Unreachable ? "dial tcp: connection refused" : null,
        _now.AddDays(-30),
        "production");

    private AlertTransitions Transitions(NpgsqlDataSource database) =>
        new(new AlertStore(database), NullLogger<AlertTransitions>.Instance, silent: _silent);

    private NotReportingEvaluator Evaluator(NpgsqlDataSource database, AlertingOptions? options = null) => new(
        new AlertStore(database),
        Transitions(database),
        new TestOptionsMonitor<AlertingOptions>(options ?? new AlertingOptions()),
        _clock,
        _silent,
        _blocks,
        _servers);

    private static Task<IReadOnlyList<AlertState>> OpenAsync(NpgsqlDataSource database) =>
        new AlertStore(database).ListOpenAsync(AlertRules.NotReporting, CancellationToken.None);

    private sealed class FakeServers : IDatabaseServerStatuses
    {
        public List<DatabaseServerStatus> Items { get; } = [];

        public Task<IReadOnlyList<DatabaseServerStatus>> ListAsync(CancellationToken cancellationToken) =>
            Task.FromResult<IReadOnlyList<DatabaseServerStatus>>(Items.ToList());
    }
}
