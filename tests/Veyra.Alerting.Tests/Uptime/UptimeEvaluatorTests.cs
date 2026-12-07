using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.Uptime;
using Veyra.Core.Alerts;
using Veyra.Core.Uptime;
using Veyra.Testing;

namespace Veyra.Alerting.Tests.Uptime;

[Collection(PostgresGroup.Name)]
public class UptimeEvaluatorTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _noon = new(2026, 12, 1, 12, 0, 0, TimeSpan.Zero);

    private readonly FakeTimeProvider _clock = new(_noon);

    private readonly FakeChecks _checks = new();

    private static CheckHealth Check(
        string name,
        UptimeState state,
        DateTimeOffset? since = null,
        DateTimeOffset? certificate = null) =>
        new(Guid.NewGuid(), "production", name, "http", "https://shop.example.com", state, since, "Status 503",
            certificate);

    [Fact]
    public async Task EvaluateAsync_CheckDown_OpensACriticalWithHowLongItHasBeenDown()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _checks.Items.Add(Check("Shop", UptimeState.Down, _noon.AddMinutes(-3)));

        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        var alert = Assert.Single(await OpenAsync(database, AlertRules.UptimeDown));
        Assert.Equal(AlertSubject.Check("Shop"), alert.Subject);
        Assert.Equal("production", alert.Environment);
        Assert.Equal(AlertSeverity.Critical, alert.Severity);
        Assert.Equal(180, alert.Value);
    }

    [Fact]
    public async Task EvaluateAsync_CheckUpAgain_ResolvesItsAlert()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _checks.Items.Add(Check("Shop", UptimeState.Down, _noon.AddMinutes(-3)));
        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        _checks.Items[0] = _checks.Items[0] with { State = UptimeState.Up, Since = _noon.AddMinutes(1) };
        _clock.Advance(TimeSpan.FromMinutes(1));
        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        Assert.Empty(await OpenAsync(database, AlertRules.UptimeDown));
    }

    [Fact]
    public async Task EvaluateAsync_CheckDeletedWhileDown_ResolvesItsAlert()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _checks.Items.Add(Check("Shop", UptimeState.Down, _noon.AddMinutes(-3)));
        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        _checks.Items.Clear();
        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        Assert.Empty(await OpenAsync(database, AlertRules.UptimeDown));
    }

    [Theory]
    [InlineData(31, null)]
    [InlineData(20, AlertSeverity.Advice)]
    [InlineData(10, AlertSeverity.Warning)]
    [InlineData(2, AlertSeverity.Critical)]
    [InlineData(-1, AlertSeverity.Critical)]
    public async Task EvaluateAsync_CertificateExpiring_RaisesByTheDaysLeft(int days, AlertSeverity? expected)
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _checks.Items.Add(Check("Shop", UptimeState.Up, _noon.AddDays(-1), _noon.AddDays(days)));

        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        var open = await OpenAsync(database, AlertRules.CertificateExpiry);
        Assert.Equal(expected, open.SingleOrDefault()?.Severity);
    }

    [Fact]
    public async Task EvaluateAsync_RulesSwitchedOff_OpenNothing()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _checks.Items.Add(Check("Shop", UptimeState.Down, _noon.AddMinutes(-3), _noon.AddDays(1)));
        var options = new AlertingOptions();
        options.UptimeDown.Enabled = false;
        options.CertificateExpiry.Enabled = false;

        await Evaluator(database, options).EvaluateAsync(CancellationToken.None);

        Assert.Empty(await OpenAsync(database, AlertRules.UptimeDown));
        Assert.Empty(await OpenAsync(database, AlertRules.CertificateExpiry));
    }

    private UptimeEvaluator Evaluator(NpgsqlDataSource database, AlertingOptions? options = null) => new(
        new AlertStore(database),
        new AlertTransitions(new AlertStore(database), NullLogger<AlertTransitions>.Instance),
        new TestOptionsMonitor<AlertingOptions>(options ?? new AlertingOptions()),
        _clock,
        _checks);

    private static Task<IReadOnlyList<AlertState>> OpenAsync(NpgsqlDataSource database, string rule) =>
        new AlertStore(database).ListOpenAsync(rule, CancellationToken.None);

    private sealed class FakeChecks : IUptimeHealth
    {
        public List<CheckHealth> Items { get; } = [];

        public Task<IReadOnlyList<CheckHealth>> ListAsync(CancellationToken cancellationToken) =>
            Task.FromResult<IReadOnlyList<CheckHealth>>(Items.ToList());
    }
}
