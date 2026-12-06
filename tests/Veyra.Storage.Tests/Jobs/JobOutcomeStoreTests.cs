using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using Veyra.Core.Activity;
using Veyra.Core.Alerts;
using Veyra.Core.Jobs;
using Veyra.Core.Telemetry;
using Veyra.Core.Traces;
using Veyra.Storage.Activity;
using Veyra.Storage.Jobs;
using Veyra.Storage.Traces;
using Veyra.Testing;

namespace Veyra.Storage.Tests.Jobs;

/// <summary>
/// The failed-job rule's own read (ADR 0059): the traced jobs with a failed run in the window and the jobs of the open
/// alerts, each with its newest finished runs by when they ended.
/// </summary>
[Collection(PostgresGroup.Name)]
public class JobOutcomeStoreTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _noon = new(2026, 11, 26, 12, 0, 0, TimeSpan.Zero);

    private static readonly DateTimeOffset _from = _noon.AddDays(-1);

    private static readonly DateTimeOffset _to = _noon.AddMinutes(1);

    [Fact]
    public async Task ListAsync_TracedJobsWithAFailure_AreReadAndAgentJobsAndJobsThatOnlySucceededAreNot()
    {
        await using var database = await CreateAsync();
        await JobRunStoreTests.Spans(database).WriteAsync(
            [
                JobRunStoreTests.JobRoot(1, "import", _noon.AddMinutes(-30), 1000, SpanStatus.Error),
                JobRunStoreTests.JobRoot(2, "export", _noon.AddMinutes(-30), 1000, SpanStatus.Ok),
            ],
            default);
        await new ActivityStore(database).WriteAsync(
            [JobRunStoreTests.Agent("a1", "Nightly backup", "0", "0", 60, _noon.AddMinutes(-20), "failed")],
            default);

        var outcomes = await Store(database).ListAsync(Query([]), default);

        var outcome = Assert.Single(outcomes);
        Assert.Equal(Billing("import"), outcome.Job);
        Assert.Equal([JobRunStatus.Failed], outcome.Latest);
        Assert.True(outcome.Ran);
    }

    [Fact]
    public async Task ListAsync_RunThatStartedEarlierEndedLater_IsTheNewest()
    {
        await using var database = await CreateAsync();

        // The long run started first and failed last; the short one started later and ended long before it.
        await JobRunStoreTests.Spans(database).WriteAsync(
            [
                JobRunStoreTests.JobRoot(1, "import", _noon.AddMinutes(-30), 20 * 60_000, SpanStatus.Error),
                JobRunStoreTests.JobRoot(2, "import", _noon.AddMinutes(-25), 60_000, SpanStatus.Ok),
            ],
            default);

        var outcome = Assert.Single(await Store(database).ListAsync(Query([]), default));

        Assert.Equal([JobRunStatus.Failed, JobRunStatus.Succeeded], outcome.Latest);
    }

    [Fact]
    public async Task ListAsync_OverlappingReplicas_AreOneJobOrderedByTheirEnds()
    {
        await using var database = await CreateAsync();

        // Two replicas of the service start the job at once: one fails, and the other succeeds a minute later.
        await JobRunStoreTests.Spans(database).WriteAsync(
            [
                JobRunStoreTests.JobRoot(1, "import", _noon.AddMinutes(-10), 60_000, SpanStatus.Error),
                JobRunStoreTests.JobRoot(2, "import", _noon.AddMinutes(-10), 120_000, SpanStatus.Ok),
            ],
            default);

        var outcome = Assert.Single(await Store(database).ListAsync(Query([]), default));

        Assert.Equal([JobRunStatus.Succeeded, JobRunStatus.Failed], outcome.Latest);
    }

    [Fact]
    public async Task ListAsync_ManyRuns_ReadsAsManyAsAskedNewestFirst()
    {
        await using var database = await CreateAsync();
        await JobRunStoreTests.Spans(database).WriteAsync(
            [
                .. Enumerable.Range(0, 5).Select(i => JobRunStoreTests.JobRoot(
                    i + 1,
                    "import",
                    _noon.AddMinutes(i - 10),
                    1000,
                    i == 4 ? SpanStatus.Ok : SpanStatus.Error)),
            ],
            default);

        var outcome = Assert.Single(await Store(database).ListAsync(Query([]) with { Runs = 2 }, default));

        Assert.Equal([JobRunStatus.Succeeded, JobRunStatus.Failed], outcome.Latest);
    }

    [Fact]
    public async Task ListAsync_OpenJobs_AreReadWithoutAFailureAndSayWhetherTheyStillRun()
    {
        await using var database = await CreateAsync();

        // One ran ten days ago only; one succeeded today; one never ran in the 30 days.
        await JobRunStoreTests.Spans(database).WriteAsync(
            [
                JobRunStoreTests.JobRoot(1, "weekly", _noon.AddDays(-10), 1000, SpanStatus.Error),
                JobRunStoreTests.JobRoot(2, "export", _noon.AddMinutes(-5), 1000, SpanStatus.Ok),
            ],
            default);

        var outcomes = (await Store(database).ListAsync(
                Query([Billing("weekly"), Billing("export"), Billing("gone")]),
                default))
            .ToDictionary(outcome => outcome.Job.Name);

        Assert.Equal(["export", "gone", "weekly"], outcomes.Keys.Order());
        Assert.Empty(outcomes["weekly"].Latest);
        Assert.True(outcomes["weekly"].Ran);
        Assert.Equal([JobRunStatus.Succeeded], outcomes["export"].Latest);
        Assert.True(outcomes["export"].Ran);
        Assert.Empty(outcomes["gone"].Latest);
        Assert.False(outcomes["gone"].Ran);
    }

    [Fact]
    public async Task ListAsync_JobWithoutAnEnvironment_IsFoundByItsKey()
    {
        await using var database = await CreateAsync();
        await JobRunStoreTests.Spans(database).WriteAsync(
            [
                JobRunStoreTests.JobRoot(1, "import", _noon.AddMinutes(-30), 1000, SpanStatus.Error) with
                {
                    Environment = null,
                },
                JobRunStoreTests.JobRoot(2, "export", _noon.AddMinutes(-30), 1000, SpanStatus.Ok) with
                {
                    Environment = null,
                },
            ],
            default);

        var outcomes = await Store(database).ListAsync(
            Query([Billing("export") with { Environment = null }]),
            default);

        Assert.Equal(
            ["export:Succeeded", "import:Failed"],
            outcomes
                .Select(outcome => $"{outcome.Job.Name}:{outcome.Latest.Single()}")
                .Order());
        Assert.All(outcomes, outcome => Assert.Null(outcome.Job.Environment));
    }

    [Fact]
    public async Task ListAsync_TwoEnvironments_AreTwoJobs()
    {
        await using var database = await CreateAsync();
        await JobRunStoreTests.Spans(database).WriteAsync(
            [
                JobRunStoreTests.JobRoot(1, "import", _noon.AddMinutes(-30), 1000, SpanStatus.Error),
                JobRunStoreTests.JobRoot(2, "import", _noon.AddMinutes(-30), 1000, SpanStatus.Error) with
                {
                    Environment = "staging",
                },
            ],
            default);

        var outcomes = await Store(database).ListAsync(Query([]), default);

        Assert.Equal(["production", "staging"], outcomes.Select(outcome => outcome.Job.Environment!).Order());
    }

    internal static JobKey Billing(string job) => new(
        JobSource.Trace,
        "production",
        new TelemetryBlock(AlertBlockKind.Service, "billing"),
        job);

    private static JobOutcomeQuery Query(IReadOnlyList<JobKey> open) =>
        new(_from, _to, JobSource.Trace, open, 10, _noon.AddDays(-30));

    private static JobOutcomeStore Store(NpgsqlDataSource database) => new(database);

    private async Task<NpgsqlDataSource> CreateAsync()
    {
        var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        await new SpanPartitions(database, TimeProvider.System, NullLogger<SpanPartitions>.Instance)
            .EnsureAsync(_noon, default);
        await new ActivityPartitions(database, TimeProvider.System, NullLogger<ActivityPartitions>.Instance)
            .EnsureAsync(_noon, default);
        await new JobRunPartitions(database, TimeProvider.System, NullLogger<JobRunPartitions>.Instance)
            .EnsureAsync(_noon, default);

        return database;
    }
}
