using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.Issues;
using Veyra.Core.Alerts;
using Veyra.Testing;

namespace Veyra.Alerting.Tests.Issues;

/// <summary>A new issue, or one that came back after a release, raises an alert once (VEY-98, ADR 0036).</summary>
[Collection(PostgresGroup.Name)]
public class IssueAlertsTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _noon = new(2026, 11, 30, 12, 0, 0, TimeSpan.Zero);

    private readonly FakeTimeProvider _clock = new(_noon);

    private readonly FakeExceptionRecords _records = new();

    [Fact]
    public void Judge_NewRegressedOrOld_IsAWarningOrNothing()
    {
        var issue = Issue(firstSeen: _noon.AddHours(-1));
        var regressed = issue with { FirstSeen = _noon.AddDays(-9), RegressedAt = _noon.AddHours(-2) };

        Assert.Equal(AlertSeverity.Warning, IssueRule.Judge(issue, _noon));
        Assert.Equal(AlertSeverity.Warning, IssueRule.Judge(regressed, _noon));
        Assert.Equal((1, 2), (IssueRule.Measure(issue, _noon), IssueRule.Measure(regressed, _noon)));
        Assert.Null(IssueRule.Judge(issue with { FirstSeen = _noon.AddDays(-2) }, _noon));
        Assert.Null(IssueRule.Judge(issue with { State = IssueState.Resolved }, _noon));
        Assert.Null(IssueRule.Judge(issue with { State = IssueState.Ignored }, _noon));
    }

    [Fact]
    public async Task EvaluateAsync_NewIssue_OpensAnAlertOnItsService_ThatClosesWhenResolved()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _records.Add(_noon.AddMinutes(-5), service: "payments-gateway");
        await Tracker(database).RunAsync(default);

        await Evaluator(database).EvaluateAsync(default);
        var open = Assert.Single(await OpenAsync(database));
        var issue = Assert.Single(await new IssueStore(database, _clock).ListAsync(Window(), default));
        await new IssueStore(database, _clock).ChangeAsync(issue.Issue.Id, IssueState.Resolved, null, "Ana", default);
        _clock.Advance(TimeSpan.FromMinutes(1));
        await Evaluator(database).EvaluateAsync(default);

        Assert.Equal(
            (AlertSeverity.Warning, AlertBlockKind.Service, "payments-gateway", $"#{issue.Issue.Id} TimeoutException"),
            (open.Severity, open.Subject.Kind, open.Subject.Name, open.Subject.Part));
        Assert.Empty(await OpenAsync(database));
    }

    [Fact]
    public async Task EvaluateAsync_Disabled_OpensNothing()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _records.Add(_noon.AddMinutes(-5));
        await Tracker(database).RunAsync(default);
        var options = new AlertingOptions();
        options.NewIssue.Enabled = false;

        await Evaluator(database, options).EvaluateAsync(default);

        Assert.Empty(await OpenAsync(database));
    }

    private IssueTracker Tracker(NpgsqlDataSource database) => new(_records, new IssueStore(database, _clock), _clock);

    private IssueAlertEvaluator Evaluator(NpgsqlDataSource database, AlertingOptions? options = null) => new(
        new IssueStore(database, _clock),
        new AlertStore(database),
        new AlertTransitions(new AlertStore(database), NullLogger<AlertTransitions>.Instance),
        new TestOptionsMonitor<AlertingOptions>(options ?? new AlertingOptions()),
        _clock);

    private static Task<IReadOnlyList<AlertState>> OpenAsync(NpgsqlDataSource database) =>
        new AlertStore(database).ListOpenAsync(AlertRules.NewIssue, CancellationToken.None);

    private static IssueQuery Window() => new(_noon.AddDays(-1), _noon.AddMinutes(1), null, null, null);

    private static Issue Issue(DateTimeOffset firstSeen) =>
        new(
            Id: 1,
            Environment: "production",
            Fingerprint: "f",
            Service: "payments-gateway",
            Type: "System.TimeoutException",
            Function: "PspClient.Authorize",
            Message: "m",
            FirstSeen: firstSeen,
            LastSeen: _noon,
            FirstVersion: null,
            LastVersion: null,
            Occurrences: 1,
            State: IssueState.Open,
            StateChangedAt: null,
            StateChangedBy: null,
            ResolvedVersion: null,
            RegressedAt: null,
            RegressedVersion: null);
}
