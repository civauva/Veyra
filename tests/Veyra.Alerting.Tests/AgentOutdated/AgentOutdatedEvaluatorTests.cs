using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Veyra.Alerting.AgentOutdated;
using Veyra.Alerting.Alerts;
using Veyra.Core.Agents;
using Veyra.Core.Alerts;
using Veyra.Testing;

namespace Veyra.Alerting.Tests.AgentOutdated;

/// <summary>The advice on an agent installed with an older Veyra (VEY-127).</summary>
[Collection(PostgresGroup.Name)]
public class AgentOutdatedEvaluatorTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _noon = new(2026, 12, 10, 12, 0, 0, TimeSpan.Zero);

    private readonly FakeTimeProvider _clock = new(_noon);

    private readonly FakeAgents _agents = new();

    private static AgentStatus Agent(string name, string? host, string version, int? behind) =>
        new(name, "Online", _noon, version, host, "0.140.0", behind);

    [Fact]
    public async Task EvaluateAsync_AgentReleasesBehind_OpensAdviceOnItsHost()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _agents.Items.Add(Agent("Company network", "sqlprod-agent", "0.138.0", 2));

        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        var alert = Assert.Single(await OpenAsync(database));
        Assert.Equal(AlertSubject.Host("sqlprod-agent"), alert.Subject);
        Assert.Equal(AlertSeverity.Advice, alert.Severity);
        Assert.Equal(2, alert.Value);
    }

    [Fact]
    public async Task EvaluateAsync_TwoAgentsOnOneHost_KeepOneAdviceForTheFurthestBehind()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _agents.Items.Add(Agent("Company network", "sqlprod-agent", "0.138.0", 2));
        _agents.Items.Add(Agent("Second network", "sqlprod-agent", "0.139.0", 1));
        _agents.Items.Add(Agent("Third network", "sqlprod-agent", "0.140.1", 0));

        await Evaluator(database).EvaluateAsync(CancellationToken.None);
        _clock.Advance(TimeSpan.FromMinutes(1));
        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        var alert = Assert.Single(await OpenAsync(database));
        Assert.Equal(2, alert.Value);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    [InlineData(null)]
    public async Task EvaluateAsync_AgentCurrentNewerOrUnknown_OpensNothing(int? behind)
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _agents.Items.Add(Agent("Company network", "sqlprod-agent", "0.140.1", behind));

        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        Assert.Empty(await OpenAsync(database));
    }

    [Fact]
    public async Task EvaluateAsync_AgentUpdated_ResolvesItsAdvice()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _agents.Items.Add(Agent("Company network", "sqlprod-agent", "0.138.0", 2));
        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        _agents.Items[0] = Agent("Company network", "sqlprod-agent", "0.140.1", 0);
        _clock.Advance(TimeSpan.FromMinutes(1));
        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        Assert.Empty(await OpenAsync(database));
    }

    [Fact]
    public async Task EvaluateAsync_AgentRemoved_ResolvesItsAdvice()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _agents.Items.Add(Agent("Company network", "sqlprod-agent", "0.138.0", 2));
        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        _agents.Items.Clear();
        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        Assert.Empty(await OpenAsync(database));
    }

    [Fact]
    public async Task EvaluateAsync_RuleSwitchedOff_OpensNothing()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _agents.Items.Add(Agent("Company network", "sqlprod-agent", "0.138.0", 2));
        var options = new AlertingOptions();
        options.AgentOutdated.Enabled = false;

        await Evaluator(database, options).EvaluateAsync(CancellationToken.None);

        Assert.Empty(await OpenAsync(database));
    }

    private AgentOutdatedEvaluator Evaluator(NpgsqlDataSource database, AlertingOptions? options = null) => new(
        new AlertStore(database),
        new AlertTransitions(new AlertStore(database), NullLogger<AlertTransitions>.Instance),
        new TestOptionsMonitor<AlertingOptions>(options ?? new AlertingOptions()),
        _clock,
        _agents);

    private static Task<IReadOnlyList<AlertState>> OpenAsync(NpgsqlDataSource database) =>
        new AlertStore(database).ListOpenAsync(AlertRules.AgentOutdated, CancellationToken.None);

    private sealed class FakeAgents : IAgentStatuses
    {
        public List<AgentStatus> Items { get; } = [];

        public Task<IReadOnlyList<AgentStatus>> ListAsync(CancellationToken cancellationToken) =>
            Task.FromResult<IReadOnlyList<AgentStatus>>(Items.ToList());
    }
}
