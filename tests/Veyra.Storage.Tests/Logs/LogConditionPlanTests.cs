using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using Veyra.Core.LogQueries;
using Veyra.Core.Telemetry;
using Veyra.Storage.Logs;
using Veyra.Testing;

namespace Veyra.Storage.Tests.Logs;

/// <summary>
/// An <c>OR</c> whose branches are all indexed is served by the indexes, as a <c>BitmapOr</c> within the day (ADR 0060,
/// section 3): the SQL a condition compiles to keeps each branch in a form its index can use.
/// </summary>
[Collection(PostgresGroup.Name)]
public class LogConditionPlanTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _day = new(2026, 11, 9, 0, 0, 0, TimeSpan.Zero);

    [Theory]
    [InlineData("service:orders OR service:billing", "service_name")]
    [InlineData("service in [orders, billing]", "service_name")]
    [InlineData("declined OR refunded", "log_terms")]
    [InlineData("\"card declined\" OR refunded", "log_terms")]
    public async Task SearchStatement_IndexedCondition_ReadsItsIndexes(string text, string index)
    {
        await using var database = await CreateBusyDayAsync();
        var query = Query(text);
        var words = await LogConditionWords.SplitAsync(database, query, default);

        // The statement the search runs, with plain index scans off as the walk by hours has them. PostgreSQL is left
        // to choose between the bitmap indexes, which shows the SQL keeps each branch in the form its index serves.
        await using var command = LogConditionSql.WalksHours(query.Condition!)
            ? LogStore.CreateWordSearchCommand(query, query.From, query.To, 101, words)
            : LogStore.CreateSearchCommand(query, query.From, query.To, 101, words);
        var plan = await QueryPlan.ExplainAsync(
            database,
            command,
            [("enable_indexscan", "off"), ("enable_seqscan", "off")]);

        Assert.True(
            plan.Indexes.Any(name => name.Contains(index, StringComparison.Ordinal)),
            $"{text}: {string.Join(", ", plan.Indexes)}");
    }

    /// <summary>
    /// A page of an attribute condition may walk the time index, which PostgreSQL rightly prefers when testing a record
    /// is cheap and the page fills soon; a count needs every match, so it must reach them through the indexes.
    /// </summary>
    /// <param name="text">The condition.</param>
    /// <param name="index">A part of the name of the index the count must read.</param>
    /// <returns>A task that completes when the test has run.</returns>
    [Theory]
    [InlineData("Tenant:acme OR Tenant:globex", "attributes")]
    [InlineData("Tenant in [acme, globex]", "attributes")]
    [InlineData("has:Refund", "attributes")]
    [InlineData("stack:PspClient.cs OR declined", "attributes")]
    [InlineData("stack:PspClient.cs OR declined", "log_terms")]
    [InlineData("declined OR refunded", "log_terms")]
    public async Task CountStatement_IndexedCondition_ReadsItsIndexes(string text, string index)
    {
        await using var database = await CreateBusyDayAsync();
        var query = Query(text);
        var words = await LogConditionWords.SplitAsync(database, query, default);

        await using var command = LogCounts.CreateCommand(
            query,
            TimeSpan.FromHours(1),
            countable: false,
            uncounted: [],
            conditionWords: words);
        var plan = await QueryPlan.ExplainAsync(database, command, [("enable_seqscan", "off")]);

        Assert.True(
            plan.Indexes.Any(name => name.Contains(index, StringComparison.Ordinal)),
            $"{text}: {string.Join(", ", plan.Indexes)}");
    }

    private static LogQuery Query(string text) =>
        new(_day, _day.AddDays(1), null, null, null, null, 100, null) { Condition = LogQueryParser.Parse(text).Root };

    /// <summary>
    /// A day of 120,000 analysed records of one busy service and tenant, with rare other services and tenants, a
    /// declined card among every 500, and a refund among every 1,000: busy enough that walking the day costs more than
    /// looking the rare terms up.
    /// </summary>
    private async Task<NpgsqlDataSource> CreateBusyDayAsync()
    {
        var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        var partitions = new LogPartitions(database, TimeProvider.System, NullLogger<LogPartitions>.Instance);
        await partitions.EnsureAsync(_day, default);

        await using var fill = database.CreateCommand(
            """
            INSERT INTO storage.log_record
                (timestamp, observed_at, severity, severity_text, body, service_name, environment, attributes,
                 resource_attributes)
            SELECT at, at, 3, 'Information',
                   CASE WHEN i % 500 = 0 THEN 'card declined'
                        WHEN i % 1000 = 1 THEN 'payment refunded'
                        ELSE 'payment accepted ' || i END,
                   CASE WHEN i % 400 = 0 THEN 'orders' WHEN i % 450 = 1 THEN 'billing' ELSE 'payments' END,
                   'production',
                   jsonb_build_object(
                       'Tenant',
                       CASE WHEN i % 300 = 0 THEN 'acme' WHEN i % 350 = 1 THEN 'globex' ELSE 'initech' END)
                       || CASE WHEN i % 1000 = 1 THEN '{"Refund": "1"}'::jsonb ELSE '{}'::jsonb END
                       || CASE WHEN i % 700 = 0
                               THEN '{"exception.stacktrace": "at PspClient.cs:line 12"}'::jsonb
                               ELSE '{}'::jsonb END,
                   '{}'
            FROM generate_series(0, 119999) AS i,
                 LATERAL (SELECT timestamptz '2026-11-09 00:00:00+00' + i * interval '720 ms') AS time (at);
            ANALYZE storage.log_record;
            """);
        await fill.ExecuteNonQueryAsync();

        return database;
    }
}
