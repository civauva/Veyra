using System.Globalization;
using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using Veyra.Core.LogQueries;
using Veyra.Core.Telemetry;
using Veyra.Storage.Logs;
using Veyra.Testing;

namespace Veyra.Storage.Tests.Logs;

/// <summary>
/// An Admin chooses up to 10 properties to index (ADR 0060, section 4). Each day of logs gets an index per property,
/// built in the background newest day first, and a query's terms on a property use it once every day of the query's
/// range has it.
/// </summary>
[Collection(PostgresGroup.Name)]
public class LogIndexedPropertiesTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _day = new(2026, 11, 9, 0, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task BuildNextAsync_PropertyPinned_IndexesEveryDayNewestFirst()
    {
        await using var database = await CreateAsync();
        var properties = new LogIndexedProperties(database, TimeProvider.System);

        Assert.Equal(
            LogPropertyChange.Added,
            await properties.PinAsync("Elapsed", LogPropertyKind.Number, "ada", default));
        Assert.Empty(properties.ReadyFor(_day, _day.AddDays(1)));

        // The partitions run from the day before to two days after; the newest is built first.
        Assert.True(await properties.BuildNextAsync(default));
        Assert.Equal([DateOnly.FromDateTime(_day.AddDays(2).UtcDateTime)], await IndexedDaysAsync(database));

        while (await properties.BuildNextAsync(default))
        {
        }

        var listed = Assert.Single((await properties.ReadAsync(default)).Indexed);
        Assert.Equal(
            ("Elapsed", LogPropertyKind.Number, "ada", 4, 4),
            (listed.Name, listed.Kind, listed.AddedBy, listed.DaysIndexed, listed.Days));
        Assert.True(listed.Bytes > 0);
        Assert.Equal(LogPropertyKind.Number, properties.ReadyFor(_day, _day.AddDays(1))["Elapsed"]);
    }

    [Fact]
    public async Task ReadyFor_DayWithoutTheIndex_LeavesThePropertyOut()
    {
        await using var database = await CreateAsync();
        var properties = new LogIndexedProperties(database, TimeProvider.System);
        await properties.PinAsync("Tenant", LogPropertyKind.Text, "ada", default);

        // The two newest days are built; the day of the query and the one before are not yet.
        await properties.BuildNextAsync(default);
        await properties.BuildNextAsync(default);

        Assert.Contains("Tenant", properties.ReadyFor(_day.AddDays(1), _day.AddDays(2)).Keys);
        Assert.Empty(properties.ReadyFor(_day.AddHours(12), _day.AddDays(1).AddHours(1)));
    }

    [Fact]
    public async Task BuildNextAsync_PropertyUnpinned_DropsItsIndexes()
    {
        await using var database = await CreateAsync();
        var properties = new LogIndexedProperties(database, TimeProvider.System);
        await properties.PinAsync("Tenant", LogPropertyKind.Text, "ada", default);

        while (await properties.BuildNextAsync(default))
        {
        }

        Assert.True(await properties.UnpinAsync("Tenant", default));
        Assert.Empty(properties.ReadyFor(_day, _day.AddDays(1)));

        while (await properties.BuildNextAsync(default))
        {
        }

        Assert.Empty(await IndexedDaysAsync(database));
        Assert.False(await properties.UnpinAsync("Tenant", default));
    }

    [Fact]
    public async Task PinAsync_TwiceOrPastTheMost_IsRefused()
    {
        await using var database = await CreateAsync();
        var properties = new LogIndexedProperties(database, TimeProvider.System);

        for (var index = 0; index < LogPropertyNames.Most; index++)
        {
            Assert.Equal(
                LogPropertyChange.Added,
                await properties.PinAsync($"P{index}", LogPropertyKind.Text, "ada", default));
        }

        Assert.Equal(LogPropertyChange.Exists, await properties.PinAsync("P0", LogPropertyKind.Number, "ada", default));
        Assert.Equal(LogPropertyChange.Full, await properties.PinAsync("P10", LogPropertyKind.Text, "ada", default));
    }

    /// <summary>
    /// With the indexes built, a term an index serves reads it: a comparison with a number, a prefix, and equality.
    /// </summary>
    /// <param name="text">The condition.</param>
    /// <returns>A task that completes when the test has run.</returns>
    [Theory]
    [InlineData("Elapsed>9990")]
    [InlineData("Elapsed<=3 service:payments")]
    [InlineData("Tenant:glo*")]
    [InlineData("Tenant:globex")]
    [InlineData("Tenant in [acme, globex]")]
    [InlineData("Tenant>initech")]
    public async Task Search_TermOnAnIndexedProperty_ReadsItsIndex(string text)
    {
        await using var database = await CreateAsync();
        await FillAsync(database);
        var properties = new LogIndexedProperties(database, TimeProvider.System);
        await properties.PinAsync("Elapsed", LogPropertyKind.Number, "ada", default);
        await properties.PinAsync("Tenant", LogPropertyKind.Text, "ada", default);

        while (await properties.BuildNextAsync(default))
        {
        }

        var query = LogStore.Planned(
            new LogQuery(_day, _day.AddDays(1), null, null, null, null, 100, null)
            {
                Condition = LogQueryParser.Parse(text).Root,
            },
            properties);
        await using var command = LogCounts.CreateCommand(
            query,
            TimeSpan.FromHours(1),
            countable: false,
            uncounted: [],
            conditionWords: null);
        var plan = await QueryPlan.ExplainAsync(database, command, [("enable_seqscan", "off")]);

        Assert.True(
            plan.Indexes.Any(name => name.Contains("_prop_", StringComparison.Ordinal)),
            $"{text}: {string.Join(", ", plan.Indexes)}");
    }

    /// <summary>
    /// A value longer than a btree entry may be, as a stack trace in a text property, is stored all the same: the index
    /// holds only its start. A query finds values longer than that start exactly, as it checks the whole value after
    /// the index found it, though others share the start.
    /// </summary>
    /// <param name="condition">
    /// The condition, with <c>{0}</c> for a value of 1,500 characters and <c>{1}</c> for its first 300.
    /// </param>
    /// <param name="expected">The lines it finds, by their message.</param>
    /// <returns>A task that completes when the test has run.</returns>
    [Theory]
    [InlineData("Tenant:\"{0}\"", "long")]
    [InlineData("Tenant in [acme, \"{0}\"]", "long")]
    [InlineData("Tenant:{1}*", "huge long")]
    [InlineData("Tenant>\"{1}\"", "huge long")]
    public async Task WriteAsync_LongValueOfAnIndexedTextProperty_IsStoredAndFound(string condition, string expected)
    {
        await using var database = await CreateAsync();
        var properties = new LogIndexedProperties(database, TimeProvider.System);
        await properties.PinAsync("Tenant", LogPropertyKind.Text, "ada", default);

        while (await properties.BuildNextAsync(default))
        {
        }

        // Random characters do not compress, so the value stays larger than a btree entry may be.
        var value = string.Concat(Enumerable.Range(0, 200).Select(_ => Guid.NewGuid().ToString("N")));
        var store = new LogStore(database, properties);
        await store.WriteAsync(
            [
                Record("huge", value),
                Record("long", value[..1500]),
                Record("short", value[..250]),
                Record("other", "!"),
            ],
            default);

        var text = string.Format(CultureInfo.InvariantCulture, condition, value[..1500], value[..300]);
        var page = await store.SearchAsync(
            new LogQuery(_day, _day.AddDays(1), null, null, null, null, 100, null)
            {
                Condition = LogQueryParser.Parse(text).Root,
            },
            default);

        Assert.Equal(expected.Split(' '), page.Items.Select(item => item.Record.Body).Order(StringComparer.Ordinal));
    }

    [Fact]
    public async Task MeasureAsync_ComparisonOnAPropertyOnceIndexed_ChecksNothing()
    {
        await using var database = await CreateAsync();
        await FillAsync(database);
        var properties = new LogIndexedProperties(database, TimeProvider.System);
        var costs = new LogQueryCostReader(database, properties);
        var query = new LogQuery(_day, _day.AddDays(1), null, null, null, null, 100, null)
        {
            Condition = LogQueryParser.Parse("Tenant:initech Elapsed>5").Root,
        };
        await properties.PinAsync("Elapsed", LogPropertyKind.Number, "ada", default);

        var before = await costs.MeasureAsync(query, LogQueryUse.Count, default);

        while (await properties.BuildNextAsync(default))
        {
        }

        var after = await costs.MeasureAsync(query, LogQueryUse.Count, default);

        Assert.True(before.CheckedRecords > 40_000, $"Checked {before.CheckedRecords} before the index.");
        Assert.Equal(0, after.CheckedRecords);
    }

    [Theory]
    [InlineData("Elapsed")]
    [InlineData("http.route")]
    [InlineData("db.query/summary")]
    [InlineData("user@tenant")]
    public void IsValid_KeysOfAttributes_AreValid(string name)
    {
        Assert.True(LogPropertyNames.IsValid(name));
    }

    [Theory]
    [InlineData("")]
    [InlineData("it's")]
    [InlineData("a b")]
    [InlineData("a\"b")]
    public void IsValid_OtherCharacters_AreRefused(string name)
    {
        Assert.False(LogPropertyNames.IsValid(name));
        Assert.False(LogPropertyNames.IsValid(new string('a', LogPropertyNames.Longest + 1)));
    }

    private static LogRecord Record(string body, string tenant) =>
        new(
            Timestamp: _day.AddHours(10),
            ObservedTimestamp: _day.AddHours(10),
            Severity: LogSeverity.Information,
            SeverityText: null,
            Body: body,
            ServiceName: "payments",
            Environment: "production",
            TraceId: null,
            SpanId: null,
            Attributes: new Dictionary<string, string> { ["Tenant"] = tenant },
            ResourceAttributes: new Dictionary<string, string>(),
            HostName: null);

    private static async Task<IReadOnlyList<DateOnly>> IndexedDaysAsync(NpgsqlDataSource database)
    {
        await using var command = database.CreateCommand(
            "SELECT indexname FROM pg_indexes WHERE schemaname = 'storage' AND indexname LIKE '%\\_prop\\_%'");
        await using var reader = await command.ExecuteReaderAsync();
        var days = new List<DateOnly>();

        while (await reader.ReadAsync())
        {
            Assert.True(LogPropertyIndexes.TryRead(reader.GetString(0), out var day, out _));
            days.Add(day);
        }

        return days;
    }

    // 50,000 records of the day, so PostgreSQL prefers an index to reading the day.
    private static async Task FillAsync(NpgsqlDataSource database)
    {
        await using var fill = database.CreateCommand(
            """
            INSERT INTO storage.log_record
                (timestamp, observed_at, severity, severity_text, body, service_name, environment, attributes,
                 resource_attributes)
            SELECT at, at, 3, 'Information', 'payment ' || i, 'payments', 'production',
                   jsonb_build_object(
                       'Elapsed', (i % 10000)::text,
                       'Tenant', CASE WHEN i % 300 = 0 THEN 'globex' WHEN i % 350 = 1 THEN 'acme' ELSE 'initech' END),
                   '{}'
            FROM generate_series(0, 49999) AS i,
                 LATERAL (SELECT timestamptz '2026-11-09 00:00:00+00' + i * interval '1700 ms') AS time (at);
            ANALYZE storage.log_record;
            """);
        await fill.ExecuteNonQueryAsync();
    }

    private async Task<NpgsqlDataSource> CreateAsync()
    {
        var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        var partitions = new LogPartitions(database, TimeProvider.System, NullLogger<LogPartitions>.Instance);
        await partitions.EnsureAsync(_day, default);

        return database;
    }
}
