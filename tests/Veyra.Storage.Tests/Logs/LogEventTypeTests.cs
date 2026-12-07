using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using Veyra.Core.LogQueries;
using Veyra.Core.Telemetry;
using Veyra.Storage.Logs;
using Veyra.Testing;

namespace Veyra.Storage.Tests.Logs;

/// <summary>
/// Event types (ADR 0060, section 6): a line's template is stored once with its type, <c>type:</c> reads its index, and
/// the list of types comes from the counts kept as lines are written.
/// </summary>
[Collection(PostgresGroup.Name)]
public sealed class LogEventTypeTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _day = new(2026, 11, 9, 0, 0, 0, TimeSpan.Zero);

    private static readonly LogTemplate _paid = LogTemplate.Of("Order {OrderId} paid in {Elapsed} ms");

    private static readonly LogTemplate _declined = LogTemplate.Of("Card declined for {OrderId}");

    [Fact]
    public async Task WriteAsync_LineWithATemplate_StoresItsTypeAndTheTemplateOnce()
    {
        await using var database = await CreateAsync();

        await WriteAsync(
            database,
            Line(_day.AddHours(9), "Order 1 paid in 80 ms", _paid),
            Line(_day.AddHours(11), "Order 2 paid in 95 ms", _paid),
            Line(_day.AddHours(10), "Started", null));

        Assert.Equal(1L, await ScalarAsync(database, "SELECT count(*) FROM storage.log_event_type"));
        Assert.Equal(
            $"{_paid.Text}|2026-11-09T09:00:00+00:00|2026-11-09T11:00:00+00:00",
            await ScalarAsync(
                database,
                """
                SELECT template || '|' || to_char(first_seen AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"+00:00"')
                    || '|' || to_char(last_seen AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"+00:00"')
                FROM storage.log_event_type
                """));
        Assert.Equal(
            2L,
            await ScalarAsync(database, "SELECT count(*) FROM storage.log_record WHERE event_type IS NOT NULL"));
    }

    [Fact]
    public async Task SearchAsync_TypeTerm_FindsTheLinesOfTheTypeWithTheirTemplate()
    {
        await using var database = await CreateAsync();
        await WriteAsync(
            database,
            Line(_day.AddHours(9), "Order 1 paid in 80 ms", _paid),
            Line(_day.AddHours(10), "Card declined for 2", _declined),
            Line(_day.AddHours(11), "Started", null));

        var page = await new LogStore(database).SearchAsync(Query($"type:{LogTemplate.Hex(_paid.Type)}"), default);

        var found = Assert.Single(page.Items).Record;
        Assert.Equal("Order 1 paid in 80 ms", found.Body);
        Assert.Equal(_paid, found.Template);
    }

    [Fact]
    public async Task SearchStatement_TypeTerm_ReadsTheTypeIndex()
    {
        await using var database = await CreateAsync();
        await WriteAsync(database, Line(_day.AddHours(9), "Order 1 paid in 80 ms", _paid));
        var query = Query($"type:{LogTemplate.Hex(_paid.Type)}");

        await using var command = LogStore.CreateSearchCommand(query, query.From, query.To, 101);
        var plan = await QueryPlan.ExplainAsync(database, command, [("enable_seqscan", "off")]);

        Assert.Contains(plan.Indexes, name => name.Contains("event_type", StringComparison.Ordinal));
    }

    [Fact]
    public async Task ListAsync_Range_CountsEachTypeWithItsTrendAndNewestFirst()
    {
        await using var database = await CreateAsync();
        await WriteAsync(
            database,
            Line(_day.AddHours(1), "Order 1 paid in 80 ms", _paid),
            Line(_day.AddHours(1).AddMinutes(5), "Order 2 paid in 95 ms", _paid),
            Line(_day.AddHours(3), "Order 3 paid in 70 ms", _paid),
            Line(_day.AddHours(2), "Card declined for 4", _declined));
        var types = new LogEventTypes(database);
        var query = new LogQuery(_day, _day.AddHours(4), null, null, null, null, 100, null);

        var newest = await types.ListAsync(new LogEventTypeRequest(query, TimeSpan.FromHours(1), true, 10), default);
        var most = await types.ListAsync(new LogEventTypeRequest(query, TimeSpan.FromHours(1), false, 1), default);

        Assert.NotNull(newest);
        Assert.Equal([_declined.Type, _paid.Type], newest.Items.Select(item => item.Type));
        Assert.Equal([0L, 2L, 0L, 1L], newest.Items[1].Buckets);
        Assert.Equal(3L, newest.Items[1].Records);
        Assert.Equal(_day.AddHours(1), newest.Since);
        Assert.Equal(_paid.Text, Assert.Single(most!.Items).Template);
        Assert.True(most.More);
    }

    [Fact]
    public async Task ListAsync_QueryWithWords_IsNotCounted()
    {
        await using var database = await CreateAsync();
        var query = new LogQuery(_day, _day.AddHours(4), null, null, "declined", null, 100, null);

        var list = await new LogEventTypes(database)
            .ListAsync(new LogEventTypeRequest(query, TimeSpan.FromHours(1), true, 10), default);

        Assert.Null(list);
    }

    private Task<NpgsqlDataSource> CreateAsync() => postgres.CreateMigratedDatabaseAsync(new StorageMigrations());

    private static async Task WriteAsync(NpgsqlDataSource database, params LogRecord[] lines)
    {
        await new LogPartitions(database, TimeProvider.System, NullLogger<LogPartitions>.Instance)
            .EnsureAsync(_day, CancellationToken.None);
        await new LogStore(database).WriteAsync(lines, default);
    }

    private static LogQuery Query(string text) =>
        new(_day, _day.AddDays(1), null, null, null, null, 100, null) { Condition = LogQueryParser.Parse(text).Root };

    private static LogRecord Line(DateTimeOffset at, string body, LogTemplate? template) => new(
        at,
        at,
        LogSeverity.Information,
        null,
        body,
        "orders",
        "production",
        null,
        null,
        new Dictionary<string, string>(),
        new Dictionary<string, string>(),
        Template: template);

    private static async Task<object?> ScalarAsync(NpgsqlDataSource database, string sql)
    {
        await using var command = database.CreateCommand(sql);

        return await command.ExecuteScalarAsync();
    }
}
