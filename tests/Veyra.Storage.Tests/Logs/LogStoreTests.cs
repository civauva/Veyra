using Npgsql;
using Veyra.Core.Telemetry;
using Veyra.Storage.Logs;
using Veyra.Testing;

namespace Veyra.Storage.Tests.Logs;

[Collection(PostgresGroup.Name)]
public class LogStoreTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _noon = new(2026, 11, 9, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task WriteAsync_ThenSearch_ReturnsEveryFieldNewestFirst()
    {
        await using var database = await CreateAsync();
        var store = new LogStore(database);
        var older = Record(_noon.AddMinutes(-1), "first") with
        {
            Attributes = new Dictionary<string, string> { ["http.route"] = "/pay" },
            TraceId = "4bf92f3577b34da6a3ce929d0e0e4736",
        };
        var newer = Record(_noon, "second");

        await store.WriteAsync([older, newer], CancellationToken.None);
        var page = await store.SearchAsync(Window(), CancellationToken.None);

        Assert.Equal(["second", "first"], page.Items.Select(item => item.Record.Body));
        var stored = page.Items[1].Record;
        Assert.Equal(older.Timestamp, stored.Timestamp);
        Assert.Equal("/pay", stored.Attributes["http.route"]);
        Assert.Equal("payments", stored.ResourceAttributes["service.name"]);
        Assert.Equal("production", stored.Environment);
        Assert.Equal(older.TraceId, stored.TraceId);
        Assert.Null(page.Next);
    }

    [Fact]
    public async Task SearchAsync_Filters_MatchSeverityServiceTextAndTrace()
    {
        await using var database = await CreateAsync();
        var store = new LogStore(database);
        await store.WriteAsync(
            [
                Record(_noon, "payment declined by issuer") with { Severity = LogSeverity.Error },
                Record(_noon, "payment accepted") with { Severity = LogSeverity.Information },
                Record(_noon, "order declined") with { ServiceName = "orders", Severity = LogSeverity.Error },
                Record(_noon, "traced") with { TraceId = "aaaa0000aaaa0000aaaa0000aaaa0000" },
            ],
            CancellationToken.None);

        var bySeverity = await store.SearchAsync(Window() with { MinimumSeverity = LogSeverity.Warning }, default);
        var byService = await store.SearchAsync(Window() with { Services = ["orders"] }, default);
        var byText = await store.SearchAsync(Window() with { Text = "Declined PAYMENT" }, default);
        var byTrace = await store.SearchAsync(Window() with { TraceId = "aaaa0000aaaa0000aaaa0000aaaa0000" }, default);

        Assert.Equal(2, bySeverity.Items.Count);
        Assert.Equal("order declined", Assert.Single(byService.Items).Record.Body);
        Assert.Equal("payment declined by issuer", Assert.Single(byText.Items).Record.Body);
        Assert.Equal("traced", Assert.Single(byTrace.Items).Record.Body);
    }

    [Fact]
    public async Task SearchAsync_SpanPastTheLimit_FindsItsRecords()
    {
        // The trace screen reads its newest records up to a limit; the chosen span's oldest record is beyond it.
        const string trace = "bbbb0000bbbb0000bbbb0000bbbb0000";
        await using var database = await CreateAsync();
        var store = new LogStore(database);
        await store.WriteAsync(
            [
                Record(_noon.AddMinutes(-30), "first span starts") with { TraceId = trace, SpanId = "00f067aa0ba902b7" },
                .. Enumerable.Range(0, 5).Select(second =>
                    Record(_noon.AddSeconds(second), "busy") with { TraceId = trace, SpanId = "53995c3f42cd8ad8" }),
            ],
            CancellationToken.None);

        var newest = await store.SearchAsync(Window() with { TraceId = trace, Limit = 5 }, default);
        var bySpan = await store.SearchAsync(
            Window() with { TraceId = trace, SpanId = "00F067AA0BA902B7", Limit = 5 },
            default);

        Assert.DoesNotContain(newest.Items, item => item.Record.Body == "first span starts");
        Assert.Equal("first span starts", Assert.Single(bySpan.Items).Record.Body);
    }

    [Fact]
    public async Task SearchAsync_AttributeAndEnvironmentFilters_MatchExactly()
    {
        await using var database = await CreateAsync();
        var store = new LogStore(database);
        await store.WriteAsync(
            [
                Record(_noon, "pay route") with { Attributes = Route("/pay") },
                Record(_noon, "order route") with { Attributes = Route("/order") },
                Record(_noon, "staging") with { Environment = "staging" },
            ],
            CancellationToken.None);

        var byAttribute = await store.SearchAsync(
            Window() with { Attributes = Route("/pay") },
            default);
        var byEnvironment = await store.SearchAsync(Window() with { Environments = ["staging"] }, default);

        Assert.Equal("pay route", Assert.Single(byAttribute.Items).Record.Body);
        Assert.Equal("staging", Assert.Single(byEnvironment.Items).Record.Body);
    }

    [Fact]
    public async Task SummarizeAsync_Window_CountsPerBucketWithErrorsAndPerService()
    {
        await using var database = await CreateAsync();
        var store = new LogStore(database);
        await store.WriteAsync(
            [
                Record(_noon.AddMinutes(-50), "a"),
                Record(_noon.AddMinutes(-50), "b") with { Severity = LogSeverity.Error },
                Record(_noon.AddMinutes(-10), "c") with { ServiceName = "orders", Severity = LogSeverity.Fatal },
            ],
            CancellationToken.None);
        var window = Window() with { From = _noon.AddHours(-1), To = _noon, Services = ["payments"] };

        var summary = await store.SummarizeAsync(window, TimeSpan.FromMinutes(30), CancellationToken.None);

        // Buckets honour every filter, including the service; the service counts ignore the service filter,
        // so the filter panel can still offer the other services.
        Assert.Equal(2, summary.Buckets.Count);
        Assert.Equal(new LogBucket(_noon.AddHours(-1), 2, 1), summary.Buckets[0]);
        Assert.Equal(new LogBucket(_noon.AddMinutes(-30), 0, 0), summary.Buckets[1]);
        Assert.Equal([new ServiceCount("payments", 2), new ServiceCount("orders", 1)], summary.Services);
    }

    [Fact]
    public async Task SearchAsync_TimeWindow_ExcludesRecordsOutsideIt()
    {
        await using var database = await CreateAsync();
        var store = new LogStore(database);
        await store.WriteAsync(
            [Record(_noon.AddHours(-2), "too old"), Record(_noon, "inside"), Record(_noon.AddHours(2), "too new")],
            CancellationToken.None);

        var page = await store.SearchAsync(Window(), CancellationToken.None);

        Assert.Equal("inside", Assert.Single(page.Items).Record.Body);
    }

    [Fact]
    public async Task SearchAsync_Cursor_PagesThroughEveryRecordExactlyOnce()
    {
        await using var database = await CreateAsync();
        var store = new LogStore(database);

        // Equal timestamps on purpose: the record ID must break the tie.
        var records = Enumerable.Range(0, 7).Select(i => Record(_noon, $"record {i}")).ToList();
        await store.WriteAsync(records, CancellationToken.None);

        var seen = new List<string>();
        LogCursor? cursor = null;
        var pages = 0;

        do
        {
            var page = await store.SearchAsync(Window() with { Limit = 3, After = cursor }, CancellationToken.None);
            seen.AddRange(page.Items.Select(item => item.Record.Body));
            cursor = page.Next;
            pages++;
        }
        while (cursor is not null);

        Assert.Equal(3, pages);
        Assert.Equal(records.Select(r => r.Body).Order(), seen.Order());
    }

    [Fact]
    public async Task SearchAsync_OldestFirst_StartsAtTheOldestRecordPastTheLimitAndPagesForward()
    {
        await using var database = await CreateAsync();
        var store = new LogStore(database);
        var records = Enumerable.Range(0, 5).Select(i => Record(_noon.AddSeconds(i), $"record {i}")).ToList();
        await store.WriteAsync(records, CancellationToken.None);

        var first = await store.SearchAsync(
            Window() with { Limit = 3, OldestFirst = true },
            CancellationToken.None);
        var second = await store.SearchAsync(
            Window() with { Limit = 3, OldestFirst = true, After = first.Next },
            CancellationToken.None);

        Assert.Equal(["record 0", "record 1", "record 2"], first.Items.Select(item => item.Record.Body));
        Assert.Equal(["record 3", "record 4"], second.Items.Select(item => item.Record.Body));
        Assert.Null(second.Next);
    }

    [Fact]
    public async Task EnsurePartitionsAsync_Today_StoresRecordsInTheDailyPartition()
    {
        await using var database = await CreateAsync();
        var partitions = new LogPartitions(
            database,
            TimeProvider.System,
            Microsoft.Extensions.Logging.Abstractions.NullLogger<LogPartitions>.Instance);

        await partitions.EnsureAsync(_noon, CancellationToken.None);
        await new LogStore(database).WriteAsync([Record(_noon, "today")], CancellationToken.None);

        Assert.Equal("storage.log_record_20261109", await PartitionOfAsync(database, "today"));
    }

    [Fact]
    public async Task EnsurePartitionsAsync_FarFutureRecord_LandsInTheDefaultPartition()
    {
        await using var database = await CreateAsync();
        var partitions = new LogPartitions(
            database,
            TimeProvider.System,
            Microsoft.Extensions.Logging.Abstractions.NullLogger<LogPartitions>.Instance);

        await partitions.EnsureAsync(_noon, CancellationToken.None);
        await new LogStore(database).WriteAsync([Record(_noon.AddDays(30), "future")], CancellationToken.None);

        // A sender with a wrong clock must not lose data: the record is kept, just not in a daily partition.
        Assert.Equal("storage.log_record_default", await PartitionOfAsync(database, "future"));
    }

    [Fact]
    public async Task GetServiceRatesAsync_CountsRecordsAndErrorsPerEnvironmentAndService()
    {
        await using var database = await CreateAsync();
        var store = new LogStore(database);
        await store.WriteAsync(
            [
                Record(_noon.AddMinutes(-4), "ok"),
                Record(_noon.AddMinutes(-3), "ok"),
                Record(_noon.AddMinutes(-2), "failed") with { Severity = LogSeverity.Error },
                Record(_noon.AddMinutes(-1), "crashed") with { Severity = LogSeverity.Fatal },
                Record(_noon.AddMinutes(-1), "staging") with { Environment = "staging" },
                Record(_noon.AddMinutes(-1), "no environment") with { ServiceName = "orders", Environment = null },
                Record(_noon.AddMinutes(-6), "before the window") with { Severity = LogSeverity.Error },
                Record(_noon, "at the end, excluded") with { Severity = LogSeverity.Error },
            ],
            CancellationToken.None);

        var rates = await store.GetServiceRatesAsync(_noon.AddMinutes(-5), _noon, CancellationToken.None);

        Assert.Equal(
            [
                new ServiceLogRate(null, "orders", 1, 0),
                new ServiceLogRate("production", "payments", 4, 2),
                new ServiceLogRate("staging", "payments", 1, 0),
            ],
            rates.OrderBy(rate => rate.Environment).ThenBy(rate => rate.ServiceName));
    }

    [Fact]
    public async Task GetServiceRatesAsync_TheAgentsOwnLogs_HaveNoErrorRate()
    {
        // The agent ships only its warnings and errors (ADR 0032), so a ratio of them would always look alarming; its
        // own rule watches it instead.
        await using var database = await CreateAsync();
        var store = new LogStore(database);
        await store.WriteAsync(
            [
                Record(_noon.AddMinutes(-2), "ok"),
                Record(_noon.AddMinutes(-1), "Exporting failed. Dropping data.") with
                {
                    ServiceName = AgentTelemetry.Service,
                    Severity = LogSeverity.Error,
                },
            ],
            CancellationToken.None);

        var rates = await store.GetServiceRatesAsync(_noon.AddMinutes(-5), _noon, CancellationToken.None);

        Assert.Equal("payments", Assert.Single(rates).ServiceName);
    }

    [Fact]
    public async Task GroupMessagesAsync_CountsEqualMessagesMostFirstWithFirstAndLastTime()
    {
        await using var database = await CreateAsync();
        var store = new LogStore(database);
        await store.WriteAsync(
            [
                Record(_noon.AddMinutes(-3), "timeout") with { Severity = LogSeverity.Error },
                Record(_noon.AddMinutes(-1), "timeout") with { Severity = LogSeverity.Fatal },
                Record(_noon.AddMinutes(-2), "declined") with { Severity = LogSeverity.Error },
                Record(_noon.AddMinutes(-2), "slow") with { Severity = LogSeverity.Warning },
                Record(_noon.AddMinutes(-2), "other service") with
                {
                    ServiceName = "orders",
                    Severity = LogSeverity.Error,
                },
            ],
            CancellationToken.None);
        var query = Window() with { MinimumSeverity = LogSeverity.Error, Services = ["payments"] };

        var groups = await store.GroupMessagesAsync(query, 5, CancellationToken.None);

        Assert.Equal(
            [
                new LogMessageGroup("timeout", 2, _noon.AddMinutes(-3), _noon.AddMinutes(-1)),
                new LogMessageGroup("declined", 1, _noon.AddMinutes(-2), _noon.AddMinutes(-2)),
            ],
            groups);
    }

    [Fact]
    public async Task GroupMessagesAsync_Limit_KeepsTheMostFrequent()
    {
        await using var database = await CreateAsync();
        var store = new LogStore(database);
        await store.WriteAsync(
            [Record(_noon, "a"), Record(_noon, "b"), Record(_noon, "b"), Record(_noon, "c"), Record(_noon, "c")],
            CancellationToken.None);

        var groups = await store.GroupMessagesAsync(Window(), 2, CancellationToken.None);

        // Equal counts are ordered by message, so the result is stable.
        Assert.Equal(["b", "c"], groups.Select(group => group.Message));
    }

    [Fact]
    public async Task SearchAsync_HostsLevelsAndPhrases_MatchExactlyAndReturnTheHost()
    {
        await using var database = await CreateAsync();
        var store = new LogStore(database);
        await store.WriteAsync(
            [
                Record(_noon, "request timed out after 30 s") with { HostName = "web-1", Severity = LogSeverity.Warning },
                Record(_noon, "out of time, timed retry") with { HostName = "web-1", Severity = LogSeverity.Warning },
                Record(_noon, "request timed out") with { HostName = "web-2", Severity = LogSeverity.Error },
                Record(_noon, "no host"),
            ],
            CancellationToken.None);

        var byHost = await store.SearchAsync(Window() with { Hosts = ["web-1"] }, default);
        var byLevel = await store.SearchAsync(
            Window() with { Levels = [LogSeverity.Error, LogSeverity.Fatal] },
            default);
        var byPhrase = await store.SearchAsync(
            Window() with { Text = "timed out", Phrases = ["TIMED OUT"] },
            default);
        var none = await store.SearchAsync(Window() with { Levels = [] }, default);

        Assert.Equal(2, byHost.Items.Count);
        Assert.All(byHost.Items, item => Assert.Equal("web-1", item.Record.HostName));
        Assert.Equal("request timed out", Assert.Single(byLevel.Items).Record.Body);
        Assert.Equal(
            ["request timed out", "request timed out after 30 s"],
            byPhrase.Items.Select(item => item.Record.Body).Order());
        Assert.Empty(none.Items);
    }

    [Fact]
    public async Task SummarizeAsync_Window_CountsEachLevelPerBucket()
    {
        await using var database = await CreateAsync();
        var store = new LogStore(database);
        await store.WriteAsync(
            [
                Record(_noon.AddMinutes(-50), "a"),
                Record(_noon.AddMinutes(-50), "b"),
                Record(_noon.AddMinutes(-40), "c") with { Severity = LogSeverity.Warning },
                Record(_noon.AddMinutes(-10).AddSeconds(7), "d") with { Severity = LogSeverity.Error },
            ],
            CancellationToken.None);
        var window = Window() with { From = _noon.AddHours(-1).AddSeconds(3), To = _noon };

        var summary = await store.SummarizeAsync(window, TimeSpan.FromMinutes(30), CancellationToken.None);

        var levels = summary.LevelsPerBucket!;
        Assert.Equal(2, levels.Count);
        Assert.Equal(2, levels[0][LogSeverity.Information]);
        Assert.Equal(1, levels[0][LogSeverity.Warning]);
        Assert.Equal(1, Assert.Single(levels[1]).Value);
        Assert.Equal(LogSeverity.Error, Assert.Single(levels[1]).Key);
    }

    [Fact]
    public async Task SummarizeAsync_HostOrExactLevel_CountsOnlyThoseRecords()
    {
        await using var database = await CreateAsync();
        var store = new LogStore(database);
        await store.WriteAsync(
            [
                Record(_noon.AddMinutes(-50), "a") with { HostName = "web-1" },
                Record(_noon.AddMinutes(-50), "b") with { HostName = "web-2", Severity = LogSeverity.Error },
                Record(_noon.AddMinutes(-20), "c") with { Severity = LogSeverity.Error },
            ],
            CancellationToken.None);
        var window = Window() with { From = _noon.AddHours(-1), To = _noon };

        var byHost = await store.SummarizeAsync(window with { Hosts = ["web-1"] }, TimeSpan.FromHours(1), default);
        var byLevel = await store.SummarizeAsync(
            window with { Levels = [LogSeverity.Error] },
            TimeSpan.FromHours(1),
            default);

        Assert.Equal((1L, 0L), (byHost.Buckets.Sum(b => b.Total), byHost.Buckets.Sum(b => b.Errors)));
        Assert.Equal((2L, 2L), (byLevel.Buckets.Sum(b => b.Total), byLevel.Buckets.Sum(b => b.Errors)));
    }

    [Fact]
    public async Task SearchAndSummarize_Stack_MatchTheStackTraceIgnoringCase()
    {
        await using var database = await CreateAsync();
        var store = new LogStore(database);
        await store.WriteAsync(
            [
                Record(_noon.AddMinutes(-30), "a") with { Attributes = Stack("SettingsController.cs:line 161") },
                Record(_noon.AddMinutes(-20), "b") with { Attributes = Stack("settingscontroller.CS:LINE 161") },
                Record(_noon.AddMinutes(-10), "c") with { Attributes = Stack("SettingsController.cs:line 16") },
                Record(_noon.AddMinutes(-5), "SettingsController.cs:line 161 in the message only"),
            ],
            CancellationToken.None);
        var window = Window() with { Stack = ["SettingsController.cs:line 161"] };

        var found = await store.SearchAsync(window, default);
        var summary = await store.SummarizeAsync(window, TimeSpan.FromHours(1), default);

        Assert.Equal(["a", "b"], found.Items.Select(item => item.Record.Body).Order());
        Assert.Equal(2L, summary.Buckets.Sum(bucket => bucket.Total));
    }

    [Fact]
    public async Task ReadExceptionsAfterAsync_Bookmark_ReadsOnlyLaterRecordsWithAnException_InTheOrderStored()
    {
        await using var database = await CreateAsync();
        var store = new LogStore(database);
        var exception = new Dictionary<string, string> { ["exception.type"] = "System.TimeoutException" };

        // The second record is days older than the first, as a late sender's would be: storage order still wins.
        await store.WriteAsync(
            [
                Record(_noon, "first") with { Attributes = exception },
                Record(_noon.AddDays(-3), "late") with { Attributes = exception },
                Record(_noon, "no exception"),
            ],
            CancellationToken.None);

        var all = await store.ReadExceptionsAfterAsync(0, 10, default);
        var after = await store.ReadExceptionsAfterAsync(all[0].Id, 10, default);
        var one = await store.ReadExceptionsAfterAsync(0, 1, default);

        Assert.Equal(["first", "late"], all.Select(record => record.Record.Body));
        Assert.True(all[0].Id < all[1].Id);
        Assert.Equal(["late"], after.Select(record => record.Record.Body));
        Assert.Equal(["first"], one.Select(record => record.Record.Body));
    }

    [Fact]
    public async Task Migrate_LogRecord_HasAnIndexOfHostAndTime()
    {
        await using var database = await CreateAsync();

        await using var command = database.CreateCommand(
            "SELECT indexdef FROM pg_indexes WHERE schemaname = 'storage' AND indexname = 'log_record_host_time'");
        var definition = (string?)await command.ExecuteScalarAsync();

        Assert.Contains("(host_name, \"timestamp\" DESC)", definition, StringComparison.Ordinal);
    }

    private Task<NpgsqlDataSource> CreateAsync() => postgres.CreateMigratedDatabaseAsync(new StorageMigrations());

    private static Dictionary<string, string> Route(string route) => new() { ["http.route"] = route };

    private static Dictionary<string, string> Stack(string frame) => new()
    {
        ["exception.type"] = "System.UnauthorizedAccessException",
        ["exception.stacktrace"] = $"System.UnauthorizedAccessException: No\n   at Shop.Get() in D:\\Build\\{frame}",
    };

    private static LogQuery Window() => new(_noon.AddHours(-1), _noon.AddHours(1), null, null, null, null, 100, null);

    private static LogRecord Record(DateTimeOffset timestamp, string body) => new(
        Timestamp: timestamp,
        ObservedTimestamp: timestamp,
        Severity: LogSeverity.Information,
        SeverityText: "Information",
        Body: body,
        ServiceName: "payments",
        Environment: "production",
        TraceId: null,
        SpanId: null,
        Attributes: new Dictionary<string, string>(),
        ResourceAttributes: new Dictionary<string, string> { ["service.name"] = "payments" });

    private static async Task<string> PartitionOfAsync(NpgsqlDataSource database, string body)
    {
        await using var command = database.CreateCommand(
            "SELECT tableoid::regclass::text FROM storage.log_record WHERE body = $1");
        command.Parameters.AddWithValue(body);

        return (string)(await command.ExecuteScalarAsync())!;
    }
}
