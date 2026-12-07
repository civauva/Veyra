using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Veyra.Core.LogKeeping;
using Veyra.Core.Telemetry;
using Veyra.Storage.Logs;
using Veyra.Testing;

namespace Veyra.Storage.Tests.Logs;

/// <summary>
/// Keep rules (ADR 0060 section 7): the copy before a day is dropped, reading the kept lines, and their months.
/// </summary>
[Collection(PostgresGroup.Name)]
public sealed class LogKeepTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _now = new(2026, 11, 9, 12, 0, 0, TimeSpan.Zero);

    private static readonly DateTimeOffset _old = _now.AddDays(-20);

    [Fact]
    public async Task ApplyAsync_KeepRule_CopiesTheMatchingLinesWithTheirCountsBeforeTheDayGoes()
    {
        await using var database = await CreateAsync();
        var rules = new LogKeepRuleStore(database, TimeProvider.System);
        await rules.SaveAsync(
            [
                new LogKeepRule(Guid.NewGuid(), "level>=error", 90),
                new LogKeepRule(Guid.NewGuid(), "service:billing", 30),
            ],
            default);
        await WriteAsync(
            database,
            Line(_old, LogSeverity.Error, "payments", "declined"),
            Line(_old, LogSeverity.Information, "payments", "paid"),
            Line(_old, LogSeverity.Error, "billing", "late"),
            Line(_old, LogSeverity.Information, "billing", "invoiced"),
            Line(_now, LogSeverity.Information, "payments", "today"));

        var result = await Retention(database, rules).ApplyAsync(_now, default);

        Assert.Contains("log_record_20261020", result.DroppedPartitions);
        Assert.Equal(
            "declined 2027-01-18,invoiced 2026-11-19,late 2027-01-18",
            await ScalarAsync(
                database,
                "SELECT string_agg(body || ' ' || keep_until, ',' ORDER BY body) FROM storage.log_record_kept"));
        Assert.Equal(3L, await ScalarAsync(database, "SELECT sum(records)::bigint FROM storage.log_kept_count_hour"));
        Assert.Equal(0L, await ScalarAsync(database, "SELECT count(*) FROM storage.log_keep_copy"));
    }

    [Fact]
    public async Task SearchAsync_WindowBeforeTheRetention_ReadsTheKeptLinesAndTheirCounts()
    {
        await using var database = await CreateAsync();
        var rules = new LogKeepRuleStore(database, TimeProvider.System);
        await rules.SaveAsync([new LogKeepRule(Guid.NewGuid(), "level>=error", 90)], default);
        await WriteAsync(
            database,
            Line(_old, LogSeverity.Error, "payments", "declined"),
            Line(_old, LogSeverity.Information, "payments", "paid"),
            Line(_now, LogSeverity.Error, "payments", "today"));
        await Retention(database, rules).ApplyAsync(_now, default);
        var store = new LogStore(
            database,
            options: new TestOptionsMonitor<StorageOptions>(new StorageOptions { LogRetentionDays = 14 }),
            clock: new FakeTimeProvider(_now));
        var query = new LogQuery(_old.AddDays(-1), _now.AddHours(1), null, null, null, null, 10, null);

        var page = await store.SearchAsync(query, default);
        var summary = await store.SummarizeAsync(query, TimeSpan.FromDays(1), default);

        Assert.Equal(["today", "declined"], page.Items.Select(item => item.Record.Body));
        Assert.Equal(2L, summary.Services.Sum(service => service.Count));
    }

    [Fact]
    public async Task SearchAsync_KeptLineWithATemplate_KeepsItsEventType()
    {
        // A kept line is still found by its type, and shows its template (ADR 0060 sections 6 and 7).
        await using var database = await CreateAsync();
        var rules = new LogKeepRuleStore(database, TimeProvider.System);
        await rules.SaveAsync([new LogKeepRule(Guid.NewGuid(), "level>=error", 90)], default);
        var template = LogTemplate.Of("Card declined for {OrderId}");
        await WriteAsync(
            database,
            Line(_old, LogSeverity.Error, "payments", "Card declined for 7") with { Template = template });
        await Retention(database, rules).ApplyAsync(_now, default);
        var store = new LogStore(
            database,
            options: new TestOptionsMonitor<StorageOptions>(new StorageOptions { LogRetentionDays = 14 }),
            clock: new FakeTimeProvider(_now));
        var query = new LogQuery(_old.AddDays(-1), _now.AddHours(1), null, null, null, null, 10, null);

        var page = await store.SearchAsync(query, default);

        Assert.Equal(template, Assert.Single(page.Items).Record.Template);
    }

    [Fact]
    public async Task SearchAsync_DayCopiedButNotYetDropped_ReadsEachLineOnce()
    {
        await using var database = await CreateAsync();
        await WriteAsync(database, Line(_old, LogSeverity.Error, "payments", "declined"));
        var copy = new LogKeepCopy(database, NullLogger<LogKeepCopy>.Instance) { Pause = TimeSpan.Zero };
        await copy.CopyDayAsync(
            DateOnly.FromDateTime(_old.UtcDateTime),
            [new LogKeepRule(Guid.NewGuid(), "level>=error", 90)],
            default);
        var store = new LogStore(
            database,
            options: new TestOptionsMonitor<StorageOptions>(new StorageOptions { LogRetentionDays = 14 }),
            clock: new FakeTimeProvider(_now));
        var query = new LogQuery(_old.AddDays(-1), _now, null, null, null, null, 10, null);

        var page = await store.SearchAsync(query, default);
        var summary = await store.SummarizeAsync(query, TimeSpan.FromDays(1), default);

        Assert.Equal(["declined"], page.Items.Select(item => item.Record.Body));
        Assert.Equal(1L, summary.Services.Sum(service => service.Count));
    }

    [Fact]
    public async Task CopyDayAsync_RunAgainAfterItStopped_CopiesNothingTwice()
    {
        await using var database = await CreateAsync();
        await WriteAsync(database, Line(_old, LogSeverity.Error, "payments", "declined"));
        var copy = new LogKeepCopy(database, NullLogger<LogKeepCopy>.Instance) { Pause = TimeSpan.Zero };
        LogKeepRule[] rules = [new LogKeepRule(Guid.NewGuid(), "level>=error", 90)];

        var first = await copy.CopyDayAsync(DateOnly.FromDateTime(_old.UtcDateTime), rules, default);
        var again = await copy.CopyDayAsync(DateOnly.FromDateTime(_old.UtcDateTime), rules, default);

        Assert.Equal((1L, 0L), (first, again));
        Assert.Equal(1L, await ScalarAsync(database, "SELECT count(*) FROM storage.log_record_kept"));
    }

    [Fact]
    public async Task ApplyAsync_EveryDayOfAKeptMonthPassed_DropsTheMonthWhole()
    {
        await using var database = await CreateAsync();
        var rules = new LogKeepRuleStore(database, TimeProvider.System);
        await rules.SaveAsync([new LogKeepRule(Guid.NewGuid(), "level>=error", 15)], default);
        await WriteAsync(database, Line(_old, LogSeverity.Error, "payments", "declined"));
        await Retention(database, rules).ApplyAsync(_now, default);

        var december = new DateTimeOffset(2026, 12, 1, 1, 0, 0, TimeSpan.Zero);

        var result = await Retention(database, rules).ApplyAsync(december, default);

        Assert.Contains("log_record_kept_202611", result.DroppedPartitions);
        Assert.Equal(true, await ScalarAsync(database, "SELECT to_regclass('storage.log_record_kept_202611') IS NULL"));
        Assert.Equal(
            true,
            await ScalarAsync(database, "SELECT to_regclass('storage.log_kept_count_hour_202611') IS NULL"));
    }

    [Fact]
    public async Task ApplyAsync_OverTheSizeBudget_DropsNormalDaysFirstAndThenKeptMonths()
    {
        await using var database = await CreateAsync();
        var rules = new LogKeepRuleStore(database, TimeProvider.System);
        await rules.SaveAsync([new LogKeepRule(Guid.NewGuid(), "level>=error", 90)], default);
        await WriteAsync(
            database,
            Line(_now.AddDays(-2), LogSeverity.Error, "payments", "declined"),
            Line(_now, LogSeverity.Information, "payments", "today"));
        var tiny = new StorageOptions { LogRetentionDays = 14, MaxLogStorageGigabytes = 0.000001 };

        var result = await new LogRetention(
            database,
            new TestOptionsMonitor<StorageOptions>(tiny),
            TimeProvider.System,
            NullLogger<LogRetention>.Instance,
            rules,
            new LogKeepCopy(database, NullLogger<LogKeepCopy>.Instance) { Pause = TimeSpan.Zero })
            .ApplyAsync(_now, default);

        var dropped = result.DroppedPartitions.ToList();
        Assert.InRange(dropped.IndexOf("log_record_20261107"), 0, dropped.IndexOf("log_record_kept_202702") - 1);
        Assert.Equal(0L, await ScalarAsync(database, "SELECT count(*) FROM storage.log_record_kept"));
    }

    [Fact]
    public async Task SaveAsync_KeepRules_ListsThemInTheirNewOrder()
    {
        await using var database = await CreateAsync();
        var store = new LogKeepRuleStore(database, TimeProvider.System);
        var errors = new LogKeepRule(Guid.NewGuid(), "level>=error", 90);
        var billing = new LogKeepRule(Guid.NewGuid(), "service:billing", 30);
        await store.SaveAsync([errors, billing], default);

        await store.SaveAsync([billing with { Days = 60 }, errors], default);

        Assert.Equal([billing with { Days = 60 }, errors], await store.ListAsync(default));
    }

    private Task<NpgsqlDataSource> CreateAsync() => postgres.CreateMigratedDatabaseAsync(new StorageMigrations());

    private static async Task WriteAsync(NpgsqlDataSource database, params LogRecord[] lines)
    {
        var partitions = new LogPartitions(database, TimeProvider.System, NullLogger<LogPartitions>.Instance);

        foreach (var day in lines.Select(line => line.Timestamp.Date).Distinct())
        {
            await partitions.EnsureAsync(new DateTimeOffset(day, TimeSpan.Zero), CancellationToken.None);
        }

        await new LogStore(database).WriteAsync(lines, default);
    }

    private static LogRetention Retention(NpgsqlDataSource database, LogKeepRuleStore rules) => new(
        database,
        new TestOptionsMonitor<StorageOptions>(new StorageOptions { LogRetentionDays = 14 }),
        TimeProvider.System,
        NullLogger<LogRetention>.Instance,
        rules,
        new LogKeepCopy(database, NullLogger<LogKeepCopy>.Instance) { Pause = TimeSpan.Zero });

    private static LogRecord Line(DateTimeOffset at, LogSeverity severity, string service, string body) => new(
        at,
        at,
        severity,
        null,
        body,
        service,
        "production",
        null,
        null,
        new Dictionary<string, string>(),
        new Dictionary<string, string>());

    private static async Task<object?> ScalarAsync(NpgsqlDataSource database, string sql)
    {
        await using var command = database.CreateCommand(sql);

        return await command.ExecuteScalarAsync();
    }
}
