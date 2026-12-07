using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using Veyra.Core.LogQueries;
using Veyra.Core.Telemetry;
using Veyra.Storage.Logs;
using Veyra.Testing;

namespace Veyra.Storage.Tests.Logs;

/// <summary>
/// A query's <c>OR</c>, <c>NOT</c>, comparisons, lists, <c>has:</c>, and wildcards (ADR 0060) mean the same in the
/// database as in memory: the stored search, the counts, Live, and the alerts agree on every record.
/// </summary>
[Collection(PostgresGroup.Name)]
public class LogConditionTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _day = new(2026, 11, 9, 0, 0, 0, TimeSpan.Zero);

    private static readonly IReadOnlyDictionary<string, LogPropertyKind> _indexed =
        new Dictionary<string, LogPropertyKind>(StringComparer.Ordinal)
        {
            ["Elapsed"] = LogPropertyKind.Number,
            ["Tenant"] = LogPropertyKind.Text,
        };

    private static readonly string[] _words =
        ["card", "declined", "payment", "accepted", "timeout", "deadlock", "retry", "shipped", "order", "Timed", "OUT"];

    private static readonly string[] _terms =
    [
        "declined", "\"card declined\"", "time*", "*lock", "d*d", "PAYMENT", "\"timed out\"", "!!!",
        "service:orders", "service:pay*", "service!=billing", "service in [orders, billing]",
        "env:production", "env!=production", "host:web-1", "host:web*", "-host:web-2",
        "level:error", "level>=warn", "level<error", "level!=info", "level in [error, fatal]", "level<=debug",
        "trace:4BF92F3577B34DA6A3CE929D0E0E4736", "trace!=4bf92f3577b34da6a3ce929d0e0e4736",
        "trace in [4BF92F3577B34DA6A3CE929D0E0E4736, aaaa0000aaaa0000aaaa0000aaaa0000]",
        "span:00F067AA0BA902B7",
        "stack:PspClient.cs", "stack:\"pspclient.cs:line 12\"",
        "Tenant:acme", "Tenant:ac*", "Tenant!=acme", "Tenant in [acme, globex]", "has:Tenant",
        "Elapsed>100", "Elapsed>=2000", "Elapsed<1e3", "Elapsed<=.5", "Elapsed>abc", "Tenant<globex",
        "Code:50%_x", "Code:50*",
    ];

    /// <summary>
    /// Generated queries find and count what the matcher finds, with the properties written the plain way and, when
    /// indexed (ADR 0060, section 4), on their indexes' own expressions.
    /// </summary>
    /// <param name="indexed">Whether Elapsed is indexed as a number and Tenant as text.</param>
    /// <returns>A task that completes when the test has run.</returns>
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task SearchAndSummarize_GeneratedQueries_AgreeWithTheMatcher(bool indexed)
    {
        await using var database = await CreateAsync();
        var store = new LogStore(database);
        var records = Records(new Random(60)).ToList();
        await store.WriteAsync(records, default);
        var stored = await StoredAsync(store);
        var random = new Random(195);
        var checkedQueries = 0;
        var selective = 0;

        for (var attempt = 0; attempt < 400; attempt++)
        {
            var text = Query(random, depth: 0);
            var parse = LogQueryParser.Parse(text);

            if (parse.Root is not { } root)
            {
                continue;
            }

            checkedQueries++;
            var matcher = LogQueryMatcher.Compile(root);
            var expected = stored.Where(item => matcher.Matches(item.Record)).Select(item => item.Id).ToHashSet();
            var query = Window() with
            {
                Condition = root,
                Limit = 1_000,
                IndexedProperties = indexed ? _indexed : null,
            };
            selective += expected.Count > 0 && expected.Count < stored.Count ? 1 : 0;

            var found = (await store.SearchAsync(query, default)).Items.Select(item => item.Id).ToHashSet();
            var counted = (await store.SummarizeAsync(query, TimeSpan.FromHours(1), default)).Buckets.Sum(b => b.Total);

            Assert.True(expected.SetEquals(found), $"{text}: expected {expected.Count} records, found {found.Count}.");
            Assert.True(expected.Count == counted, $"{text}: expected {expected.Count} records, counted {counted}.");
        }

        Assert.True(checkedQueries > 300, $"Only {checkedQueries} generated queries parsed.");

        // Agreement on nothing or on everything proves little; most queries must pick some records and leave others.
        Assert.True(
            selective > checkedQueries / 2,
            $"Only {selective} of {checkedQueries} queries picked some records.");
    }

    [Theory]
    [InlineData("service:orders OR level:error")]
    [InlineData("NOT service:orders")]
    [InlineData("service:ord* level in [error, fatal]")]
    [InlineData("env!=production")]
    public async Task Summarize_ConditionOnWhatTheCountsKeep_CountsLikeTheRecords(string text)
    {
        await using var database = await CreateAsync();
        var store = new LogStore(database);
        var records = Records(new Random(7)).ToList();
        await store.WriteAsync(records, default);
        var root = LogQueryParser.Parse(text).Root!;
        var matcher = LogQueryMatcher.Compile(root);

        // A window of whole hours is counted from the hour counts, not the records.
        var summary = await store.SummarizeAsync(Window() with { Condition = root }, TimeSpan.FromHours(1), default);

        Assert.Equal(records.Count(record => matcher.Matches(record)), summary.Buckets.Sum(bucket => bucket.Total));
        Assert.True(LogConditionSql.IsCountable(root));
    }

    [Fact]
    public async Task Search_ConditionWithAWordOfTheText_PagesThroughBoth()
    {
        await using var database = await CreateAsync();
        var store = new LogStore(database);
        var records = Records(new Random(11)).ToList();
        await store.WriteAsync(records, default);
        var root = LogQueryParser.Parse("deadlock OR level>=error").Root!;
        var matcher = LogQueryMatcher.Compile(root);
        var expected = records.Count(record =>
            MessageWords.Of(record.Body).Contains("order") && matcher.Matches(record));
        var query = Window() with { Text = "order", Condition = root, Limit = 7 };
        var found = 0;

        for (var page = await store.SearchAsync(query, default); ; page = await store.SearchAsync(
                 query with { After = page.Next },
                 default))
        {
            found += page.Items.Count;

            if (page.Next is null)
            {
                break;
            }
        }

        Assert.Equal(expected, found);
    }

    [Theory]
    [InlineData("12", 12d)]
    [InlineData("-1.5e3", -1500d)]
    [InlineData("+.5", 0.5d)]
    [InlineData("7.", 7d)]
    [InlineData("1e999", null)]
    [InlineData("12ms", null)]
    [InlineData("0x1A", null)]
    [InlineData("NaN", null)]
    [InlineData(" 12", null)]
    [InlineData("12\n", null)]
    [InlineData("123456789012345678901234567890123", null)]
    public async Task AsNumber_Text_ReadsWhatTheMatcherReads(string text, double? expected)
    {
        await using var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        await using var command = database.CreateCommand("SELECT storage.as_number($1)");
        command.Parameters.AddWithValue(text);

        var actual = await command.ExecuteScalarAsync();

        Assert.Equal(expected, actual is DBNull ? null : (double?)actual);
        Assert.Equal(expected is not null, LogQueryNumbers.TryParse(text, out _));
    }

    private static LogQuery Window() => new(_day, _day.AddDays(1), null, null, null, null, 100, null);

    // A random query of the terms above, joined by AND and OR, some negated, some in brackets.
    private static string Query(Random random, int depth)
    {
        var parts = random.Next(1, 4);
        var joined = new List<string>();

        for (var index = 0; index < parts; index++)
        {
            var part = depth < 2 && random.Next(4) == 0
                ? $"({Query(random, depth + 1)})"
                : _terms[random.Next(_terms.Length)];

            joined.Add(random.Next(5) == 0 ? $"NOT {part}" : part);
        }

        return string.Join(random.Next(2) == 0 ? " " : " OR ", joined);
    }

    private static IEnumerable<LogRecord> Records(Random random)
    {
        string? Pick(params string?[] values) => values[random.Next(values.Length)];

        for (var index = 0; index < 600; index++)
        {
            var at = _day.AddSeconds(random.Next(24 * 3600));
            var body = string.Join(
                ' ',
                Enumerable.Range(0, random.Next(1, 6)).Select(_ => _words[random.Next(_words.Length)]));
            var attributes = new Dictionary<string, string>(StringComparer.Ordinal);

            if (Pick("acme", "globex", "initech", null) is { } tenant)
            {
                attributes["Tenant"] = tenant;
            }

            if (Pick("5", "120", "2000", "999.5", "0.5", "1e3", "abc", "12ms", null) is { } elapsed)
            {
                attributes["Elapsed"] = elapsed;
            }

            if (Pick("50%_x", "50ax", "500", null) is { } code)
            {
                attributes["Code"] = code;
            }

            if (random.Next(5) == 0)
            {
                attributes["exception.stacktrace"] = "at Payments.PspClient.Charge() in PspClient.cs:line 12";
            }

            yield return new LogRecord(
                Timestamp: at,
                ObservedTimestamp: at,
                Severity: (LogSeverity)random.Next(1, 7),
                SeverityText: null,
                Body: body,
                ServiceName: Pick("orders", "payments", "billing")!,
                Environment: Pick("production", "staging", null),
                TraceId: Pick("4bf92f3577b34da6a3ce929d0e0e4736", "aaaa0000aaaa0000aaaa0000aaaa0000", null),
                SpanId: Pick("00f067aa0ba902b7", null),
                Attributes: attributes,
                ResourceAttributes: new Dictionary<string, string>(),
                HostName: Pick("web-1", "web-2", null));
        }
    }

    private static async Task<IReadOnlyList<StoredLogRecord>> StoredAsync(LogStore store)
    {
        var page = await store.SearchAsync(Window() with { Limit = 10_000 }, default);

        Assert.Null(page.Next);

        return page.Items;
    }

    private async Task<NpgsqlDataSource> CreateAsync()
    {
        var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        var partitions = new LogPartitions(database, TimeProvider.System, NullLogger<LogPartitions>.Instance);
        await partitions.EnsureAsync(_day, default);

        return database;
    }
}
