using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Veyra.Core.LogQueries;
using Veyra.Core.Telemetry;
using Veyra.Storage.Logs;
using Veyra.Testing;

namespace Veyra.Storage.Tests.Logs;

/// <summary>
/// A grouping the counts answer must read the counts, and the lines only at the edges of its window (ADR 0060,
/// section 8). These tests read the plan PostgreSQL makes, so a change that sends a grouping back to the lines fails
/// here, not in production.
/// </summary>
[Collection(PostgresGroup.Name)]
public class LogGroupQueryPlanTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _today = new(2026, 11, 9, 0, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task CreateCommand_ThreeWholeDaysByAProperty_ReadsOnlyTheHourGroupCounts()
    {
        var (database, store) = await CreateAsync();
        await using var owned = database;

        var plan = await ExplainAsync(database, store, "| count by Tenant", _today.AddDays(-3), _today);

        Assert.All(plan.Relations, relation => Assert.StartsWith("log_group_count_hour_202611", relation));
        Assert.Equal(3, plan.Relations.Distinct().Count());
    }

    [Fact]
    public async Task CreateCommand_UnalignedWindowByAProperty_ReadsLinesOnlyOfTheEdgeDays()
    {
        var (database, store) = await CreateAsync();
        await using var owned = database;

        var plan = await ExplainAsync(
            database,
            store,
            "| count by Tenant",
            _today.AddDays(-3).AddSeconds(17),
            _today.AddHours(-1).AddSeconds(-5));

        var lines = plan.Relations.Where(relation => relation.StartsWith("log_record", StringComparison.Ordinal));
        Assert.Equal(["log_record_20261106", "log_record_20261108"], lines.Distinct().Order());
        Assert.DoesNotContain(plan.Relations, relation => relation.EndsWith("_default", StringComparison.Ordinal));
    }

    [Fact]
    public async Task CreateCommand_MeasureOfANumberOverWholeDays_ReadsOnlyItsSketches()
    {
        var (database, store) = await CreateAsync();
        await using var owned = database;

        var plan = await ExplainAsync(database, store, "service:orders | p95 of Elapsed", _today.AddDays(-3), _today);

        Assert.All(plan.Relations, relation => Assert.StartsWith("log_number_hour_202611", relation));
    }

    private static async Task<QueryPlan> ExplainAsync(
        NpgsqlDataSource database,
        LogGroupStore store,
        string text,
        DateTimeOffset from,
        DateTimeOffset to)
    {
        var parse = LogQueryParser.Parse(text);
        var request = new LogGroupRequest(
            new LogQuery(from, to, null, null, null, null, 100, null) { Condition = parse.Root },
            parse.Stage!,
            TimeSpan.FromHours(1));
        var plan = await store.PlanAsync(request, default);
        Assert.Equal(LogGroupSource.Counts, plan.Source);

        var (command, _) = await store.CreateCommandAsync(request, plan, default);
        await using var owned = command;

        return await QueryPlan.ExplainAsync(database, command);
    }

    /// <summary>
    /// Four days of lines with a chosen text and a chosen number, analysed so the planner sees real tables.
    /// </summary>
    private async Task<(NpgsqlDataSource Database, LogGroupStore Store)> CreateAsync()
    {
        var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        var partitions = new LogPartitions(database, TimeProvider.System, NullLogger<LogPartitions>.Instance);
        var properties = new LogIndexedProperties(database, new FakeTimeProvider(_today.AddDays(-5)));
        await properties.PinAsync("Tenant", LogPropertyKind.Text, "ada", default);
        await properties.PinAsync("Elapsed", LogPropertyKind.Number, "ada", default);

        await using (var started = database.CreateCommand("UPDATE storage.log_group_counts_started SET started = $1"))
        {
            started.Parameters.AddWithValue(_today.AddDays(-5));
            await started.ExecuteNonQueryAsync();
        }

        for (var day = -4; day <= 0; day++)
        {
            await partitions.EnsureAsync(_today.AddDays(day), default);
        }

        var store = new LogStore(database, properties);

        for (var hour = -4 * 24; hour < 0; hour++)
        {
            var at = _today.AddHours(hour);

            await store.WriteAsync(
                [
                    Record(at.AddMinutes(1), "acme", "12"),
                    Record(at.AddMinutes(31), "globex", "40"),
                ],
                default);
        }

        await using var analyze = database.CreateCommand("ANALYZE");
        await analyze.ExecuteNonQueryAsync();

        return (database, new LogGroupStore(database, properties));
    }

    private static LogRecord Record(DateTimeOffset at, string tenant, string elapsed) => new(
        at,
        at,
        LogSeverity.Information,
        null,
        "work done",
        "orders",
        "production",
        null,
        null,
        new Dictionary<string, string> { ["Tenant"] = tenant, ["Elapsed"] = elapsed },
        new Dictionary<string, string>());
}
