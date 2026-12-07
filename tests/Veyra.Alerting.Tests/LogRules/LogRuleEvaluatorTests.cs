using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.LogRules;
using Veyra.Alerting.Notifications;
using Veyra.Core.Alerts;
using Veyra.Core.LogRules;
using Veyra.Testing;

namespace Veyra.Alerting.Tests.LogRules;

/// <summary>
/// Alert rules on log queries checked from the counts the log writer keeps (ADR 0060 section 5): an alert opens when
/// the lines in the window pass the count, resolves when they no longer do, and the rules are handed to the writer.
/// </summary>
[Collection(PostgresGroup.Name)]
public class LogRuleEvaluatorTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _noon = new(2026, 12, 7, 12, 0, 0, TimeSpan.Zero);

    private readonly FakeTimeProvider _clock = new(_noon);

    private readonly FakeRuleCounts _counts = new();

    private readonly RecordingMatchers _matchers = new();

    [Fact]
    public async Task EvaluateAsync_MoreLinesThanTheCount_OpensTheRulesAlertOnItsService()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var rule = await CreateAsync(database, Draft());
        _counts.Lines[rule.Id] = 12;

        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        var alert = Assert.Single(await OpenAsync(database));
        Assert.Equal(LogRuleIds.Of(rule.Id), alert.Rule);
        Assert.Equal(AlertSubject.Service("billing"), alert.Subject);
        Assert.Equal("production", alert.Environment);
        Assert.Equal(AlertSeverity.Critical, alert.Severity);
        Assert.Equal((12d, 5d), (alert.Value, alert.Threshold));
        Assert.Equal(TimeSpan.FromMinutes(5), alert.Window);
        Assert.Equal(new LogRuleWindow(rule.Id, 1, TimeSpan.FromMinutes(5)), Assert.Single(_counts.Asked));
    }

    [Fact]
    public async Task EvaluateAsync_CountNoLongerPassed_ResolvesTheAlert()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var rule = await CreateAsync(database, Draft());
        _counts.Lines[rule.Id] = 12;
        await Evaluator(database).EvaluateAsync(CancellationToken.None);
        _counts.Lines[rule.Id] = 5;
        _clock.Advance(TimeSpan.FromMinutes(1));

        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        Assert.Empty(await OpenAsync(database));
    }

    [Fact]
    public async Task EvaluateAsync_FewerLinesThanTheCount_OpensOnlyOnceAWholeWindowWasCounted()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var rule = await CreateAsync(
            database,
            Draft() with { Comparison = LogRuleComparison.Below, Threshold = 10, Severity = AlertSeverity.Warning });

        await Evaluator(database).EvaluateAsync(CancellationToken.None);
        Assert.Empty(await OpenAsync(database));

        _clock.Advance(TimeSpan.FromMinutes(5));
        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        var alert = Assert.Single(await OpenAsync(database));
        Assert.Equal((AlertSeverity.Warning, 0d), (alert.Severity, alert.Value));
        Assert.Equal(LogRuleIds.Of(rule.Id), alert.Rule);
    }

    [Fact]
    public async Task EvaluateAsync_RuleSwitchedOffOrDeleted_ResolvesItsAlert()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var off = await CreateAsync(database, Draft());
        var deleted = await CreateAsync(database, Draft() with { Name = "Deleted" });
        _counts.Lines[off.Id] = 12;
        _counts.Lines[deleted.Id] = 12;
        await Evaluator(database).EvaluateAsync(CancellationToken.None);
        Assert.Equal(2, (await OpenAsync(database)).Count);

        await new LogRuleStore(database).UpdateAsync(off.Id, Draft() with { Enabled = false }, _noon, "ana", default);
        await new LogRuleStore(database).DeleteAsync(deleted.Id, default);
        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        Assert.Empty(await OpenAsync(database));
    }

    [Fact]
    public async Task EvaluateAsync_RulesSaved_HandsTheOnesInUseToTheLogWriter()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var on = await CreateAsync(database, Draft());
        await CreateAsync(database, Draft() with { Name = "Off", Enabled = false });

        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        var match = Assert.Single(_matchers.Current.Rules);
        Assert.Equal((on.Id, 1, "production"), (match.Rule, match.Version, match.Environment));
    }

    [Fact]
    public async Task EvaluateAsync_RuleSaved_NamesItsAlertsHeadline()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var rule = await CreateAsync(database, Draft());
        _counts.Lines[rule.Id] = 12;

        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        var alert = Assert.Single(await OpenAsync(database));
        Assert.Equal(
            "Billing charges failing: 12 lines in 5 minutes, more than 5",
            NotificationMessages.Headline(alert));
    }

    private LogRuleEvaluator Evaluator(NpgsqlDataSource database)
    {
        var store = new AlertStore(database);

        return new LogRuleEvaluator(
            new LogRuleBook(new LogRuleStore(database), _matchers),
            _counts,
            store,
            new AlertTransitions(store, NullLogger<AlertTransitions>.Instance),
            _clock);
    }

    private Task<LogRule> CreateAsync(NpgsqlDataSource database, LogRuleDraft draft) =>
        new LogRuleStore(database).CreateAsync(draft, _clock.GetUtcNow(), "ana", default);

    private static Task<IReadOnlyList<AlertState>> OpenAsync(NpgsqlDataSource database) =>
        new AlertStore(database).ListOpenOfLogRulesAsync(CancellationToken.None);

    private static LogRuleDraft Draft() =>
        new(
            Name: "Billing charges failing",
            Query: "service:billing AND level>=error AND \"Charge for\"",
            Environment: "production",
            Subject: AlertSubject.Service("billing"),
            Window: TimeSpan.FromMinutes(5),
            Comparison: LogRuleComparison.Above,
            Threshold: 5,
            Severity: AlertSeverity.Critical,
            Meaning: "Customers cannot pay.",
            Fix: "Check the card provider's status page.",
            Enabled: true,
            Channels: []);

    private sealed class FakeRuleCounts : ILogRuleCounts
    {
        public Dictionary<Guid, long> Lines { get; } = [];

        public List<LogRuleWindow> Asked { get; } = [];

        public Task<IReadOnlyDictionary<Guid, long>> SumAsync(
            IReadOnlyList<LogRuleWindow> windows,
            DateTimeOffset now,
            CancellationToken cancellationToken)
        {
            Asked.Clear();
            Asked.AddRange(windows);

            return Task.FromResult<IReadOnlyDictionary<Guid, long>>(
                windows.ToDictionary(window => window.Rule, window => Lines.GetValueOrDefault(window.Rule)));
        }

        public Task<IReadOnlyList<LogRuleMinute>> MinutesAsync(
            Guid rule,
            DateTimeOffset since,
            DateTimeOffset until,
            CancellationToken cancellationToken) =>
            Task.FromResult<IReadOnlyList<LogRuleMinute>>([]);
    }

    private sealed class RecordingMatchers : ILogRuleMatchers
    {
        public LogRuleSet Current { get; private set; } = LogRuleSet.Empty;

        public void Use(LogRuleSet rules) => Current = rules;
    }
}
