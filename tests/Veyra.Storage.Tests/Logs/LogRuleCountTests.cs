using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using Veyra.Core.LogRules;
using Veyra.Core.Telemetry;
using Veyra.Storage.Logs;
using Veyra.Testing;

namespace Veyra.Storage.Tests.Logs;

/// <summary>
/// The lines each log rule matched, per minute (ADR 0060 section 5): written with the lines in one transaction, and
/// read per rule over its window without reading the records.
/// </summary>
[Collection(PostgresGroup.Name)]
public class LogRuleCountTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _now = new(2026, 11, 9, 10, 7, 30, TimeSpan.Zero);

    private static readonly Guid _billing = Guid.Parse("0193a0c4-0000-7000-8000-000000000001");

    private static readonly Guid _orders = Guid.Parse("0193a0c4-0000-7000-8000-000000000002");

    [Fact]
    public async Task SumAsync_CountsWrittenWithTheirLines_AddsEachRulesMinutesInItsWindow()
    {
        await using var database = await CreateAsync();
        var store = new LogStore(database);
        await store.WriteAsync(
            [Log(_now)],
            [
                new LogRuleCount(_billing, 1, Minute(-6), 100),
                new LogRuleCount(_billing, 1, Minute(-4), 2),
                new LogRuleCount(_billing, 1, Minute(0), 3),
                new LogRuleCount(_orders, 1, Minute(-1), 7),
            ],
            default);
        await store.WriteAsync([Log(_now)], [new LogRuleCount(_billing, 1, Minute(0), 1)], default);
        var counts = new LogRuleCounts(database);

        var sums = await counts.SumAsync(
            [
                new LogRuleWindow(_billing, 1, TimeSpan.FromMinutes(5)),
                new LogRuleWindow(_orders, 1, TimeSpan.FromMinutes(1)),
            ],
            _now,
            default);

        Assert.Equal(6, sums[_billing]);
        Assert.Equal(0, sums[_orders]);
    }

    [Fact]
    public async Task SumAsync_QuietRuleAndOtherVersion_CountsZero()
    {
        await using var database = await CreateAsync();
        await new LogStore(database).WriteAsync([Log(_now)], [new LogRuleCount(_orders, 1, Minute(0), 9)], default);
        var counts = new LogRuleCounts(database);

        var sums = await counts.SumAsync(
            [new LogRuleWindow(_orders, 2, TimeSpan.FromMinutes(5)), new LogRuleWindow(_billing, 1, TimeSpan.FromMinutes(5))],
            _now,
            default);

        Assert.Equal(0, sums[_orders]);
        Assert.Equal(0, sums[_billing]);
    }

    [Fact]
    public async Task MinutesAsync_RuleCountedInTwoVersions_AddsThemPerMinute()
    {
        await using var database = await CreateAsync();
        await new LogStore(database).WriteAsync(
            [Log(_now)],
            [
                new LogRuleCount(_orders, 1, Minute(-2), 4),
                new LogRuleCount(_orders, 2, Minute(-2), 1),
                new LogRuleCount(_orders, 2, Minute(0), 5),
                new LogRuleCount(_billing, 1, Minute(0), 50),
            ],
            default);
        var counts = new LogRuleCounts(database);

        var minutes = await counts.MinutesAsync(_orders, _now.AddHours(-1), _now, default);

        Assert.Equal([new LogRuleMinute(Minute(-2), 5), new LogRuleMinute(Minute(0), 5)], minutes);
    }

    [Fact]
    public async Task WriteAsync_CountsWithoutLines_StoresNothing()
    {
        await using var database = await CreateAsync();
        await new LogStore(database).WriteAsync([], [new LogRuleCount(_orders, 1, Minute(0), 9)], default);

        var sums = await new LogRuleCounts(database).SumAsync(
            [new LogRuleWindow(_orders, 1, TimeSpan.FromMinutes(5))],
            _now,
            default);

        Assert.Equal(0, sums[_orders]);
    }

    private static DateTimeOffset Minute(int offset) =>
        new DateTimeOffset(_now.Year, _now.Month, _now.Day, _now.Hour, _now.Minute, 0, TimeSpan.Zero).AddMinutes(offset);

    private static LogRecord Log(DateTimeOffset at) =>
        new(
            Timestamp: at,
            ObservedTimestamp: at,
            Severity: LogSeverity.Error,
            SeverityText: null,
            Body: "a timeout",
            ServiceName: "orders",
            Environment: "production",
            TraceId: null,
            SpanId: null,
            Attributes: new Dictionary<string, string>(),
            ResourceAttributes: new Dictionary<string, string>(),
            HostName: null);

    private async Task<NpgsqlDataSource> CreateAsync()
    {
        var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        var partitions = new LogPartitions(database, TimeProvider.System, NullLogger<LogPartitions>.Instance);
        await partitions.EnsureAsync(_now, default);

        return database;
    }
}
