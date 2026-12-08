using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Veyra.Core.Topology;
using Veyra.Core.Traces;
using Veyra.Storage.Calls;
using Veyra.Storage.Ingest;
using Veyra.Storage.Maintenance;
using Veyra.Storage.Metrics;
using Veyra.Testing;
using static Veyra.Storage.Tests.Traces.SpanStoreTests;

namespace Veyra.Storage.Tests.Calls;

/// <summary>A line's calls per step and its sample calls, kept when spans are stored (VEY-214, ADR 0069).</summary>
[Collection(PostgresGroup.Name)]
public class CallSamplesTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _at = new(2026, 11, 30, 10, 0, 0, TimeSpan.Zero);

    private static readonly CallKey _db = new("production", "payments", CallTargetKind.Database, "postgresql pg-01");

    private static readonly CallKey _stripe = new("production", "payments", CallTargetKind.Http, "api.stripe.com");

    [Fact]
    public async Task WriteAsync_Spans_KeepTheSlowestAndTheNewestFailedCallOfEachMinute()
    {
        await using var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        await TestStores.Spans(database).WriteAsync(
        [
            Root(1, _at) with { Attributes = Attributes(("http.route", "/orders/{id}")) },
            Db(1, 2, _at.AddMilliseconds(2), 4),
            Db(1, 3, _at.AddMilliseconds(9), 30, SpanStatus.Error),
            Db(1, 4, _at.AddMilliseconds(40), 10, SpanStatus.Error) with { StatusMessage = "deadlock victim" },
            Http(1, 5, _at.AddMilliseconds(60), 900, "503"),
        ], default);
        var store = new CallCountStore(database);

        var failed = await store.ListSamplesAsync(_at.AddHours(-1), _at.AddHours(1), [_db], true, 20, default);
        var slowest = await store.ListSamplesAsync(_at.AddHours(-1), _at.AddHours(1), [_db], false, 10, default);
        var http = await store.ListSamplesAsync(_at.AddHours(-1), _at.AddHours(1), [_stripe], true, 20, default);

        var newest = Assert.Single(failed);
        Assert.Equal(
            (Id(4), 10d, "deadlock victim", "/orders/{id}"),
            (newest.SpanId, newest.DurationMs, newest.Message, newest.Route));
        Assert.True(newest.Failed);
        Assert.Equal(Trace(1), newest.TraceId);
        var slow = Assert.Single(slowest);
        Assert.Equal((Id(3), 30d, "SELECT orders", false), (slow.SpanId, slow.DurationMs, slow.Name, slow.Summarized));
        Assert.Equal("503", Assert.Single(http).Status);
    }

    [Fact]
    public async Task WriteAsync_LaterBatches_ReplaceASampleOnlyWithASlowerOrNewerCall()
    {
        await using var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        var spans = TestStores.Spans(database);
        await spans.WriteAsync([Db(1, 2, _at.AddSeconds(30), 50, SpanStatus.Error)], default);

        await spans.WriteAsync([Db(2, 3, _at.AddSeconds(10), 20, SpanStatus.Error)], default);
        await spans.WriteAsync([Db(3, 4, _at.AddSeconds(50), 5, SpanStatus.Error)], default);
        var store = new CallCountStore(database);

        var failed = await store.ListSamplesAsync(_at.AddHours(-1), _at.AddHours(1), [_db], true, 20, default);
        var slowest = await store.ListSamplesAsync(_at.AddHours(-1), _at.AddHours(1), [_db], false, 10, default);

        Assert.Equal(Id(4), Assert.Single(failed).SpanId);
        Assert.Equal(Id(2), Assert.Single(slowest).SpanId);
    }

    [Fact]
    public async Task ListSamplesAsync_ManyMinutes_FailedNewestFirstAndSlowestFirst_UpToTheLimit()
    {
        await using var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        await TestStores.Spans(database).WriteAsync(
            [
                .. Enumerable.Range(0, 5).Select(minute => Db(
                    minute + 1,
                    minute + 2,
                    _at.AddMinutes(minute),
                    10 + minute * 7 % 5,
                    SpanStatus.Error)),
            ],
            default);
        var store = new CallCountStore(database);

        var failed = await store.ListSamplesAsync(_at.AddHours(-1), _at.AddHours(1), [_db], true, 3, default);
        var slowest = await store.ListSamplesAsync(_at.AddHours(-1), _at.AddHours(1), [_db], false, 2, default);

        Assert.Equal([_at.AddMinutes(4), _at.AddMinutes(3), _at.AddMinutes(2)], failed.Select(sample => sample.Start));
        Assert.Equal([14d, 13d], slowest.Select(sample => sample.DurationMs));
        Assert.Empty(await store.ListSamplesAsync(_at.AddHours(-1), _at.AddHours(1), [_stripe], true, 3, default));
    }

    [Fact]
    public async Task ReadFlowAsync_Keys_AddUpTheirCallsPerStepAndInAll()
    {
        await using var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        await TestStores.Spans(database).WriteAsync(
        [
            Db(1, 2, _at, 4),
            Db(1, 3, _at.AddSeconds(5), 40, SpanStatus.Error),
            Db(2, 4, _at.AddMinutes(3), 8),
            Http(3, 5, _at.AddMinutes(1), 900, "200"),
        ], default);
        var store = new CallCountStore(database);

        var flow = await store.ReadFlowAsync(_at, _at.AddMinutes(4), [_db], TimeSpan.FromMinutes(2), default);
        var both = await store.ReadFlowAsync(_at, _at.AddMinutes(4), [_db, _stripe], TimeSpan.FromMinutes(4), default);

        Assert.Equal((3L, 1L, 50d), (flow.Calls, flow.Errors, flow.P95Milliseconds!.Value));
        Assert.Equal(
            [(_at, 2L, 1L), (_at.AddMinutes(2), 1L, 0L)],
            flow.Steps.Select(step => (step.Start, step.Calls, step.Errors)));
        Assert.Equal(4L, both.Calls);
        Assert.Equal(4L, Assert.Single(both.Steps).Calls);
    }

    [Fact]
    public async Task ClearAndRetention_ForgetTheSamplesWithTheCounts()
    {
        await using var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        await TestStores.Spans(database).WriteAsync(
        [
            Db(1, 2, _at.AddDays(-8), 40, SpanStatus.Error),
            Db(2, 3, _at.AddDays(-1), 40, SpanStatus.Error),
        ], default);
        var store = new CallCountStore(database);
        var retention = new IngestCountRetention(
            database,
            new FakeTimeProvider(_at),
            NullLogger<IngestCountRetention>.Instance);

        await retention.ApplyAsync(default);

        Assert.Equal(
            [Id(3)],
            (await store.ListSamplesAsync(_at.AddDays(-30), _at, [_db], true, 20, default))
                .Select(sample => sample.SpanId));

        await new StorageClearer(
            database,
            new MetricStore(
                database,
                TestStores.Options,
                TimeProvider.System,
                NullLogger<MetricStore>.Instance)).ClearAsync(default);

        Assert.Empty(await store.ListSamplesAsync(_at.AddDays(-30), _at, [_db], true, 20, default));
    }

    private static Span Root(int trace, DateTimeOffset start) =>
        Span(Trace(trace), Id(1), null, "GET /orders", start, 120);

    private static Span Db(
        int trace,
        int id,
        DateTimeOffset start,
        int milliseconds,
        SpanStatus status = SpanStatus.Unset) =>
        Span(Trace(trace), Id(id), Id(1), "SELECT orders", start, milliseconds, status) with
        {
            Attributes = Attributes(("db.system.name", "postgresql"), ("server.address", "pg-01")),
        };

    private static Span Http(int trace, int id, DateTimeOffset start, int milliseconds, string code) =>
        Span(
            Trace(trace),
            Id(id),
            Id(1),
            "POST",
            start,
            milliseconds,
            code == "200" ? SpanStatus.Unset : SpanStatus.Error) with
        {
            Attributes = Attributes(("server.address", "api.stripe.com"), ("http.response.status_code", code)),
        };

    private static Dictionary<string, string> Attributes(params (string Key, string Value)[] pairs) =>
        pairs.ToDictionary(pair => pair.Key, pair => pair.Value);
}
