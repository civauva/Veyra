using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Veyra.Alerting.AgentLoss;
using Veyra.Alerting.Alerts;
using Veyra.Core.Alerts;
using Veyra.Core.Telemetry;
using Veyra.Testing;

namespace Veyra.Alerting.Tests.AgentLoss;

[Collection(PostgresGroup.Name)]
public class AgentLossEvaluatorTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _noon = new(2026, 11, 9, 12, 0, 0, TimeSpan.Zero);

    private readonly FakeTimeProvider _clock = new(_noon);
    private readonly FakeAgentLogs _logs = new();

    [Fact]
    public async Task EvaluateAsync_AgentRefusingData_OpensAWarningOnItsHost()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _logs.Add(_noon.AddMinutes(-3), "pc-01", "Memory usage is above soft limit. Refusing data.");
        _logs.Add(_noon.AddMinutes(-2), "pc-01", "Exporting failed. Dropping data.");

        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        var alert = Assert.Single(await OpenAsync(database));
        Assert.Equal(AlertRules.AgentLoss, alert.Rule);
        Assert.Equal(AlertSubject.Host("pc-01"), alert.Subject);
        Assert.Equal(AlertSeverity.Warning, alert.Severity);
        Assert.Equal(2, alert.Value);
        Assert.Equal(1, alert.Threshold);
        Assert.Equal(AgentLossRule.Window, alert.Window);
    }

    [Fact]
    public async Task EvaluateAsync_OnlyTheAgentsWarningsInTheWindow_AreRead()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);

        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        Assert.NotEmpty(_logs.Queries);
        Assert.All(_logs.Queries, query =>
        {
            Assert.Equal([AgentTelemetry.Service], query.Services);
            Assert.Equal(LogSeverity.Warning, query.MinimumSeverity);
            Assert.Equal((_noon - AgentLossRule.Window, _noon), (query.From, query.To));
        });
    }

    [Fact]
    public async Task EvaluateAsync_OnlyRoutineLines_OpensNothing()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _logs.Add(_noon.AddMinutes(-2), "pc-01", "Exporting failed. Will retry the request after interval.");

        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        Assert.Empty(await OpenAsync(database));
    }

    [Fact]
    public async Task EvaluateAsync_WindowWithoutLoss_ClosesTheAlert()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var evaluator = Evaluator(database);
        _logs.Add(_noon.AddMinutes(-1), "pc-01", "Exporting failed. Rejecting data.");
        await evaluator.EvaluateAsync(CancellationToken.None);
        Assert.Single(await OpenAsync(database));

        _clock.Advance(AgentLossRule.Window);
        await evaluator.EvaluateAsync(CancellationToken.None);

        Assert.Empty(await OpenAsync(database));
    }

    [Fact]
    public async Task EvaluateAsync_RuleSwitchedOff_OpensNothing()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _logs.Add(_noon.AddMinutes(-1), "pc-01", "Exporting failed. Rejecting data.");
        var options = new AlertingOptions();
        options.AgentLoss.Enabled = false;

        await Evaluator(database, options).EvaluateAsync(CancellationToken.None);

        Assert.Empty(await OpenAsync(database));
    }

    private AgentLossEvaluator Evaluator(NpgsqlDataSource database, AlertingOptions? options = null) => new(
        _logs,
        new AlertStore(database),
        new AlertTransitions(new AlertStore(database), NullLogger<AlertTransitions>.Instance),
        new TestOptionsMonitor<AlertingOptions>(options ?? new AlertingOptions()),
        _clock);

    private static Task<IReadOnlyList<AlertState>> OpenAsync(NpgsqlDataSource database) =>
        new AlertStore(database).ListOpenAsync(AlertRules.AgentLoss, CancellationToken.None);
}
