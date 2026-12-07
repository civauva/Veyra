using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using Veyra.Core.LogQueries;
using Veyra.Core.Security;
using Veyra.Core.Telemetry;
using Veyra.Storage.Logs;
using Veyra.Testing;

namespace Veyra.Storage.Tests.Logs;

/// <summary>
/// The property catalog (ADR 0060, section 8): the writer keeps the names and recent values of the attributes per
/// hour, environment, and block, and the query bar's suggestions read only that.
/// </summary>
[Collection(PostgresGroup.Name)]
public class LogPropertyCatalogTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _day = new(2026, 11, 9, 0, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task NamesAsync_BatchesWritten_AreCountedByNameMostFirst()
    {
        await using var database = await CreateAsync();
        var store = new LogStore(database);
        await store.WriteAsync(
            [
                Log(_day.AddHours(10), "orders", ("Elapsed", "12"), ("Tenant", "acme")),
                Log(_day.AddHours(10), "orders", ("Elapsed", "40")),
            ],
            default);
        await store.WriteAsync([Log(_day.AddHours(11), "billing", ("Elapsed", "7"), ("tenant.id", "t-1"))], default);
        var catalog = new LogPropertyCatalog(database);

        var names = await catalog.NamesAsync(Window(), string.Empty, 10, default);
        var prefixed = await catalog.NamesAsync(Window(), "TEN", 10, default);

        Assert.Equal(
            [("Elapsed", 3L), ("Tenant", 1L), ("tenant.id", 1L)],
            names.Select(n => (n.Text, n.Records!.Value)));
        Assert.Equal(["Tenant", "tenant.id"], prefixed.Select(name => name.Text));
    }

    [Fact]
    public async Task ValuesAsync_ManyBatches_KeepsTheNewest20AndLeavesLongValuesOut()
    {
        await using var database = await CreateAsync();
        var store = new LogStore(database);

        for (var batch = 0; batch < 5; batch++)
        {
            await store.WriteAsync(
                [
                    .. Enumerable.Range(batch * 10, 10)
                        .Select(index => Log(_day.AddHours(10), "orders", ("Tenant", $"t-{index}"))),
                ],
                default);
        }

        await store.WriteAsync(
            [Log(_day.AddHours(10), "orders", ("Tenant", new string('x', LogPropertyCatalog.LongestValue + 1)))],
            default);
        var catalog = new LogPropertyCatalog(database);

        var values = await catalog.ValuesAsync(Window(), "Tenant", string.Empty, 50, default);
        var prefixed = await catalog.ValuesAsync(Window(), "Tenant", "T-4", 50, default);

        Assert.Equal(LogPropertyCatalog.ValuesKept, values.Count);
        Assert.Equal(
            Enumerable.Range(30, 20).Select(index => $"t-{index}").Order(StringComparer.Ordinal),
            values.Select(value => value.Text).Order(StringComparer.Ordinal));
        Assert.Equal(10, prefixed.Count);
        Assert.All(values, value => Assert.Null(value.Records));
    }

    [Fact]
    public async Task NamesAndValues_OutsideTheScope_AreNotSuggested()
    {
        await using var database = await CreateAsync();
        await new LogStore(database).WriteAsync(
            [
                Log(_day.AddHours(10), "orders", ("Tenant", "acme")),
                Log(_day.AddHours(10), "billing", ("Invoice", "inv-1")),
                Log(_day.AddHours(10), "orders", ("Region", "eu")) with { Environment = "staging" },
            ],
            default);
        var catalog = new LogPropertyCatalog(database);
        var seen = Window() with
        {
            Environments = ["production"],
            Blocks = new VisibleBlocks(["service:production:orders"]),
        };

        var names = await catalog.NamesAsync(seen, string.Empty, 10, default);
        var invoices = await catalog.ValuesAsync(seen, "Invoice", string.Empty, 10, default);
        var billing = await catalog.NamesAsync(Window() with { Services = ["billing"] }, string.Empty, 10, default);

        Assert.Equal(["Tenant"], names.Select(name => name.Text));
        Assert.Empty(invoices);
        Assert.Equal(["Invoice"], billing.Select(name => name.Text));
    }

    [Fact]
    public async Task NamesAsync_LongRange_ReadsOnlyItsNewest24Hours()
    {
        await using var database = await CreateAsync();
        await new LogStore(database).WriteAsync(
            [Log(_day.AddHours(-20), "orders", ("Old", "1")), Log(_day.AddHours(10), "orders", ("New", "1"))],
            default);
        var catalog = new LogPropertyCatalog(database);

        var names = await catalog.NamesAsync(
            Window() with { From = _day.AddDays(-1), To = _day.AddDays(1) },
            string.Empty,
            10,
            default);

        Assert.Equal(["New"], names.Select(name => name.Text));
    }

    private static LogQuery Window() => new(_day, _day.AddDays(1), null, null, null, null, 100, null);

    private static LogRecord Log(DateTimeOffset at, string service, params (string Key, string Value)[] attributes) =>
        new(
            Timestamp: at,
            ObservedTimestamp: at,
            Severity: LogSeverity.Information,
            SeverityText: null,
            Body: "work done",
            ServiceName: service,
            Environment: "production",
            TraceId: null,
            SpanId: null,
            Attributes: attributes.ToDictionary(attribute => attribute.Key, attribute => attribute.Value),
            ResourceAttributes: new Dictionary<string, string>(),
            HostName: null);

    private async Task<NpgsqlDataSource> CreateAsync()
    {
        var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        var partitions = new LogPartitions(database, TimeProvider.System, NullLogger<LogPartitions>.Instance);
        await partitions.EnsureAsync(_day, default);

        return database;
    }
}
