using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using Veyra.Core.LogQueries;
using Veyra.Core.Telemetry;
using Veyra.Storage.Logs;
using Veyra.Testing;

namespace Veyra.Storage.Tests.Logs;

/// <summary>
/// The planner bounds the records a query's checked terms step over before any SQL of the query runs (ADR 0060,
/// section 3): exactly from the counts where they hold the indexed part, otherwise from PostgreSQL's estimate.
/// </summary>
[Collection(PostgresGroup.Name)]
public class LogQueryCostTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _day = new(2026, 11, 9, 0, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task MeasureAsync_EveryTermIndexed_ChecksNothing()
    {
        await using var database = await CreateAsync();
        var costs = new LogQueryCostReader(database);

        var cost = await costs.MeasureAsync(Query("service:orders OR deadlock"), LogQueryUse.Count, default);

        Assert.Equal(0, cost.CheckedRecords);
    }

    [Fact]
    public async Task MeasureAsync_CountOfWhatTheCountsKeep_ChecksNothing()
    {
        await using var database = await CreateAsync();
        var costs = new LogQueryCostReader(database);

        var cost = await costs.MeasureAsync(Query("NOT service:orders"), LogQueryUse.Count, default);

        Assert.Equal(0, cost.CheckedRecords);
    }

    [Fact]
    public async Task MeasureAsync_CountWithACheckedTerm_IsTheCandidatesFromTheCountsHourByHour()
    {
        await using var database = await CreateAsync();
        var costs = new LogQueryCostReader(database);

        // The orders service writes 60 lines an hour for 4 hours; Elapsed>5 is checked on each of them.
        var cost = await costs.MeasureAsync(
            Query("service:orders Elapsed>5") with { To = _day.AddHours(6) },
            LogQueryUse.Count,
            default);

        Assert.True(cost.Exact);
        Assert.Equal(240, cost.CheckedRecords);
        Assert.Equal([60, 60, 60, 60, 0, 0], cost.CheckedPerHour);
    }

    [Fact]
    public async Task MeasureAsync_PageOfACountableCondition_StopsWhereThePageFills()
    {
        await using var database = await CreateAsync();
        var costs = new LogQueryCostReader(database);

        // Billing writes errors only in the first hour; the walk steps over every newer hour of the window first.
        var cost = await costs.MeasureAsync(
            Query("NOT service:orders") with { To = _day.AddHours(6), Limit = 10 },
            LogQueryUse.Page,
            default);

        Assert.True(cost.Exact);
        Assert.Equal(240 + 60, cost.CheckedRecords);
    }

    [Fact]
    public async Task MeasureAsync_CandidatesTheCountsDoNotHold_AreEstimated()
    {
        await using var database = await CreateAsync();
        var costs = new LogQueryCostReader(database);

        var cost = await costs.MeasureAsync(
            Query("host:web-1 Elapsed>5") with { To = _day.AddHours(6) },
            LogQueryUse.Count,
            default);

        Assert.False(cost.Exact);
        Assert.Empty(cost.CheckedPerHour);
        Assert.InRange(cost.CheckedRecords, 1, 300);
    }

    [Fact]
    public async Task GuardAsync_StatementLongerThanTheLimit_IsStoppedAndLeavesThePoolAsItWas()
    {
        await using var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());

        await using (var connection = await database.OpenConnectionAsync())
        {
            await LogTimeouts.LimitAsync(connection, transaction: null, default);
            await using var sleep = new NpgsqlCommand("SELECT pg_sleep(3)", connection);

            await Assert.ThrowsAsync<LogQueryTimeoutException>(
                () => LogTimeouts.GuardAsync(() => sleep.ExecuteScalarAsync(), default));
        }

        // The pooled connection comes back with the server's default.
        await using var command = database.CreateCommand("SHOW statement_timeout");
        Assert.Equal("0", await command.ExecuteScalarAsync());
    }

    private static LogQuery Query(string text) =>
        new(_day, _day.AddDays(1), null, null, null, null, 100, null) { Condition = LogQueryParser.Parse(text).Root };

    /// <summary>
    /// Orders writes a line a minute from 02:00 to 06:00 with Elapsed 10; billing writes an error a minute from 00:00
    /// to 01:00 from host web-1.
    /// </summary>
    private async Task<NpgsqlDataSource> CreateAsync()
    {
        var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        var partitions = new LogPartitions(database, TimeProvider.System, NullLogger<LogPartitions>.Instance);
        await partitions.EnsureAsync(_day, default);

        var orders = Enumerable.Range(0, 240).Select(minute => Log(
            _day.AddHours(2).AddMinutes(minute),
            "orders",
            LogSeverity.Information,
            host: "web-2"));
        var billing = Enumerable.Range(0, 60).Select(minute => Log(
            _day.AddMinutes(minute),
            "billing",
            LogSeverity.Error,
            host: "web-1"));
        await new LogStore(database).WriteAsync([.. orders, .. billing], default);

        await using var analyze = database.CreateCommand("ANALYZE storage.log_record");
        await analyze.ExecuteNonQueryAsync();

        return database;
    }

    private static LogRecord Log(DateTimeOffset at, string service, LogSeverity severity, string host) => new(
        Timestamp: at,
        ObservedTimestamp: at,
        Severity: severity,
        SeverityText: null,
        Body: "work done",
        ServiceName: service,
        Environment: "production",
        TraceId: null,
        SpanId: null,
        Attributes: new Dictionary<string, string> { ["Elapsed"] = "10" },
        ResourceAttributes: new Dictionary<string, string>(),
        HostName: host);
}
