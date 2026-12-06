using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.Ignores;
using Veyra.Alerting.Jobs;
using Veyra.Core.Alerts;
using Veyra.Core.Jobs;
using Veyra.Testing;

namespace Veyra.Alerting.Tests.Jobs;

[Collection(PostgresGroup.Name)]
public class JobFailedEvaluatorTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _noon = new(2026, 12, 3, 12, 0, 0, TimeSpan.Zero);

    private static readonly AlertSubject _sync = new(AlertBlockKind.Service, "CustomerSync", "Nightly sync");

    private readonly FakeTimeProvider _clock = new(_noon);
    private readonly FakeJobOutcomes _jobs = new();

    [Fact]
    public async Task EvaluateAsync_NewestRunFailed_OpensACautionOnTheJob()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _jobs.Traced("CustomerSync", "Nightly sync", [JobRunStatus.Failed, JobRunStatus.Succeeded]);

        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        var alert = Assert.Single(await OpenAsync(database));
        Assert.Equal(AlertRules.JobFailed, alert.Rule);
        Assert.Equal("production", alert.Environment);
        Assert.Equal(_sync, alert.Subject);
        Assert.Equal(AlertSeverity.Caution, alert.Severity);
        Assert.Equal(1, alert.Value);
        Assert.Equal(1, alert.Threshold);
        Assert.Equal(JobFailedRule.Window, alert.Window);
    }

    [Fact]
    public async Task EvaluateAsync_AlertOpen_ReadsTheDaysTracedFailuresAndTheOpenAlertsJobs()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var evaluator = Evaluator(database);
        _jobs.Traced("CustomerSync", "Nightly sync", [JobRunStatus.Failed]);
        await evaluator.EvaluateAsync(CancellationToken.None);

        await evaluator.EvaluateAsync(CancellationToken.None);

        Assert.Empty(_jobs.Queries[0].Open);
        var query = _jobs.Queries[1];
        Assert.Equal((_noon - JobFailedRule.Window, _noon), (query.From, query.To));
        Assert.Equal((JobSource.Trace, 1), (query.Source, query.Runs));
        Assert.Equal(_noon - JobFailedRule.Vanished, query.RanSince);
        Assert.Equal([FakeJobOutcomes.Job("CustomerSync", "Nightly sync")], query.Open);
    }

    [Fact]
    public async Task EvaluateAsync_NewestRunSucceeded_OpensNothing()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _jobs.Traced("CustomerSync", "Nightly sync", [JobRunStatus.Succeeded, JobRunStatus.Failed]);

        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        Assert.Empty(await OpenAsync(database));
    }

    [Fact]
    public async Task EvaluateAsync_LaterRunSucceeded_ClosesTheAlert()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var evaluator = Evaluator(database);
        _jobs.Traced("CustomerSync", "Nightly sync", [JobRunStatus.Failed]);
        await evaluator.EvaluateAsync(CancellationToken.None);
        Assert.Single(await OpenAsync(database));

        _jobs.Outcomes.Clear();
        _jobs.Traced("CustomerSync", "Nightly sync", [JobRunStatus.Succeeded, JobRunStatus.Failed]);
        _clock.Advance(TimeSpan.FromMinutes(15));
        await evaluator.EvaluateAsync(CancellationToken.None);

        Assert.Empty(await OpenAsync(database));
        var resolved = Assert.Single(await new AlertStore(database).ListAsync(_noon, CancellationToken.None));
        Assert.Equal(0, resolved.Value);
        Assert.Equal(_noon.AddMinutes(15), resolved.ResolvedAt);
    }

    [Fact]
    public async Task EvaluateAsync_NoFinishedRunInTheWindow_KeepsTheAlert()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var evaluator = Evaluator(database);
        _jobs.Traced("CustomerSync", "Nightly sync", [JobRunStatus.Failed]);
        await evaluator.EvaluateAsync(CancellationToken.None);

        _jobs.Outcomes.Clear();
        _jobs.Traced("CustomerSync", "Nightly sync", []);
        _clock.Advance(JobFailedRule.Window * 2);
        await evaluator.EvaluateAsync(CancellationToken.None);

        Assert.Single(await OpenAsync(database));
    }

    [Fact]
    public async Task EvaluateAsync_JobWithoutARunIn30Days_ClosesTheAlertKeepingItsLastMeasurement()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var evaluator = Evaluator(database);
        _jobs.Traced("CustomerSync", "Nightly sync", [JobRunStatus.Failed]);
        await evaluator.EvaluateAsync(CancellationToken.None);

        _jobs.Outcomes.Clear();
        _jobs.Traced("CustomerSync", "Nightly sync", [], ran: false);
        _clock.Advance(JobFailedRule.Vanished);
        await evaluator.EvaluateAsync(CancellationToken.None);

        Assert.Empty(await OpenAsync(database));
        var resolved = Assert.Single(await new AlertStore(database).ListAsync(_clock.GetUtcNow(), CancellationToken.None));
        Assert.Equal(1, resolved.Value);
    }

    [Fact]
    public async Task EvaluateAsync_SameJobInTwoEnvironments_IsTwoJobs()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _jobs.Traced("CustomerSync", "Nightly sync", [JobRunStatus.Failed], "production");
        _jobs.Traced("CustomerSync", "Nightly sync", [JobRunStatus.Succeeded], "staging");

        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        Assert.Equal(["production"], (await OpenAsync(database)).Select(alert => alert.Environment));
    }

    [Fact]
    public async Task EvaluateAsync_SameJobFailingInTwoEnvironments_OpensOneAlertForEach()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _jobs.Traced("CustomerSync", "Nightly sync", [JobRunStatus.Failed], "production");
        _jobs.Traced("CustomerSync", "Nightly sync", [JobRunStatus.Failed], "staging");

        await Evaluator(database).EvaluateAsync(CancellationToken.None);

        Assert.Equal(
            ["production", "staging"],
            (await OpenAsync(database)).Select(alert => alert.Environment!).Order());
    }

    [Fact]
    public async Task EvaluateAsync_TwoFailuresInARowSet_OpensOnTheSecondFailure()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var options = new AlertingOptions();
        options.JobFailed.FailuresInARow = 2;
        var evaluator = Evaluator(database, options);
        _jobs.Traced("CustomerSync", "Nightly sync", [JobRunStatus.Failed, JobRunStatus.Succeeded]);
        await evaluator.EvaluateAsync(CancellationToken.None);
        Assert.Empty(await OpenAsync(database));

        _jobs.Outcomes.Clear();
        _jobs.Traced("CustomerSync", "Nightly sync", [JobRunStatus.Failed, JobRunStatus.Failed]);
        await evaluator.EvaluateAsync(CancellationToken.None);

        Assert.Single(await OpenAsync(database));
        Assert.All(_jobs.Queries, query => Assert.Equal(2, query.Runs));
    }

    [Fact]
    public async Task EvaluateAsync_RuleSwitchedOff_ReadsAndOpensNothing()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _jobs.Traced("CustomerSync", "Nightly sync", [JobRunStatus.Failed]);
        var options = new AlertingOptions();
        options.JobFailed.Enabled = false;

        await Evaluator(database, options).EvaluateAsync(CancellationToken.None);

        Assert.Empty(_jobs.Queries);
        Assert.Empty(await OpenAsync(database));
    }

    [Fact]
    public async Task EvaluateAsync_JobIgnored_OpensNothing()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var ignores = new AlertIgnores(new AlertIgnoreStore(database), new AlertStore(database), _clock);
        await ignores.IgnoreAsync(
            new AlertIgnore(
                Guid.CreateVersion7(),
                AlertRules.JobFailed,
                _sync.Kind,
                _sync.Name,
                _sync.Part,
                null,
                _noon,
                null,
                "Ana"),
            CancellationToken.None);
        _jobs.Traced("CustomerSync", "Nightly sync", [JobRunStatus.Failed]);
        _jobs.Traced("CustomerSync", "Hourly export", [JobRunStatus.Failed]);

        await Evaluator(database, ignores: ignores).EvaluateAsync(CancellationToken.None);

        Assert.Equal(["Hourly export"], (await OpenAsync(database)).Select(alert => alert.Subject.Part));
    }

    private JobFailedEvaluator Evaluator(
        NpgsqlDataSource database,
        AlertingOptions? options = null,
        AlertIgnores? ignores = null) => new(
        _jobs,
        new AlertStore(database),
        new AlertTransitions(new AlertStore(database), NullLogger<AlertTransitions>.Instance, ignores),
        new TestOptionsMonitor<AlertingOptions>(options ?? new AlertingOptions()),
        _clock);

    private static Task<IReadOnlyList<AlertState>> OpenAsync(NpgsqlDataSource database) =>
        new AlertStore(database).ListOpenAsync(AlertRules.JobFailed, CancellationToken.None);
}
