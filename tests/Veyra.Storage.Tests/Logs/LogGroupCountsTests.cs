using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using Veyra.Core.LogQueries;
using Veyra.Core.Telemetry;
using Veyra.Storage.Logs;
using Veyra.Testing;

namespace Veyra.Storage.Tests.Logs;

/// <summary>
/// The group counts (ADR 0060, section 8): the log writer counts each batch by host and by the values of the chosen
/// properties per minute and hour, and sketches their numbers per hour, so Explore groups any range without reading
/// the lines.
/// </summary>
[Collection(PostgresGroup.Name)]
public class LogGroupCountsTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _hour = new(2026, 11, 9, 10, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task WriteAsync_HostsAndAChosenProperty_AreCountedPerMinuteAndHour()
    {
        await using var database = await CreateAsync();
        var properties = await ChooseAsync(database, ("Tenant", LogPropertyKind.Text));
        var store = new LogStore(database, properties);

        await store.WriteAsync(
            [
                Log(_hour.AddMinutes(1), "web-1", ("Tenant", "acme"), ("Region", "eu")),
                Log(_hour.AddMinutes(1), "web-1", ("Tenant", "acme")),
                Log(_hour.AddMinutes(2), "web-2", ("Tenant", "globex")),
                Log(_hour.AddMinutes(2), null),
            ],
            default);

        Assert.Equal(
            [
                ("minute", 1, string.Empty, "web-1", 1, 2L),
                ("minute", 1, string.Empty, "web-2", 2, 1L),
                ("minute", 3, "Tenant", "acme", 1, 2L),
                ("minute", 3, "Tenant", "globex", 2, 1L),
                ("hour", 1, string.Empty, "web-1", 0, 2L),
                ("hour", 1, string.Empty, "web-2", 0, 1L),
                ("hour", 3, "Tenant", "acme", 0, 2L),
                ("hour", 3, "Tenant", "globex", 0, 1L),
            ],
            await GroupRowsAsync(database));
    }

    [Fact]
    public async Task WriteAsync_MoreThanTheMostValuesAnHour_CountsTheRestAsOther()
    {
        await using var database = await CreateAsync();
        var properties = await ChooseAsync(database, ("Tenant", LogPropertyKind.Text));
        var most = LogGroupValues.MostPerHour;

        await new LogStore(database, properties).WriteAsync(
            [.. Enumerable.Range(0, most - 2).Select(index => Log(_hour, "web-1", ("Tenant", $"t-{index}")))],
            default);

        // A new writer, as after a restart, learns the hour's values from the table before it admits more.
        await new LogStore(database, properties).WriteAsync(
            [.. Enumerable.Range(0, most + 3).Select(index => Log(_hour, "web-1", ("Tenant", $"t-{index}")))],
            default);

        var values = (await GroupRowsAsync(database))
            .Where(row => row.Table == "hour" && row.Dimension == 3)
            .ToList();

        Assert.Equal(most, values.Count(row => row.Value is not null));
        Assert.Equal(3L, values.Single(row => row.Value is null).Records);
        Assert.Equal(2L, values.Single(row => row.Value == "t-0").Records);
    }

    [Fact]
    public async Task WriteAsync_LongValue_IsCountedByItsBeginning()
    {
        await using var database = await CreateAsync();
        var properties = await ChooseAsync(database, ("Tenant", LogPropertyKind.Text));
        var value = new string('x', LogGroupCounts.LongestValue + 40);

        await new LogStore(database, properties).WriteAsync([Log(_hour, "web-1", ("Tenant", value))], default);

        var row = (await GroupRowsAsync(database)).First(row => row.Dimension == 3);
        Assert.Equal(value[..LogGroupCounts.LongestValue], row.Value);
    }

    [Fact]
    public async Task WriteAsync_PropertyNotChosen_IsNotCounted()
    {
        await using var database = await CreateAsync();
        var properties = await ChooseAsync(database, ("Tenant", LogPropertyKind.Text));

        await new LogStore(database, properties).WriteAsync([Log(_hour, null, ("Region", "eu"))], default);

        Assert.Empty(await GroupRowsAsync(database));
    }

    [Fact]
    public async Task WriteAsync_ChosenNumber_SketchesItsNumbersPerHour()
    {
        await using var database = await CreateAsync();
        var properties = await ChooseAsync(database, ("Elapsed", LogPropertyKind.Number));
        var store = new LogStore(database, properties);

        await store.WriteAsync(
            [
                Log(_hour.AddMinutes(1), null, ("Elapsed", "40")),
                Log(_hour.AddMinutes(2), null, ("Elapsed", "40.5")),
                Log(_hour.AddMinutes(3), null, ("Elapsed", "1e3")),
                Log(_hour.AddMinutes(4), null, ("Elapsed", "slow")),
            ],
            default);
        await store.WriteAsync([Log(_hour.AddMinutes(5), null, ("Elapsed", "-2"))], default);

        Assert.Equal(
            [
                (LogNumberSketch.BucketOf(-2), 1L, -2d, -2d, -2d),
                (LogNumberSketch.BucketOf(40), 2L, 80.5, 40d, 40.5),
                (LogNumberSketch.BucketOf(1000), 1L, 1000d, 1000d, 1000d),
            ],
            await NumberRowsAsync(database));

        // The text counts keep every value, the one that is not a number too.
        Assert.Equal(5, (await GroupRowsAsync(database)).Count(row => row.Table == "hour"));
    }

    private static async Task<LogIndexedProperties> ChooseAsync(
        NpgsqlDataSource database,
        params (string Name, LogPropertyKind Kind)[] chosen)
    {
        var properties = new LogIndexedProperties(database, TimeProvider.System);

        foreach (var (name, kind) in chosen)
        {
            await properties.PinAsync(name, kind, "ada", default);
        }

        return properties;
    }

    private static async Task<List<(string Table, int Dimension, string Name, string? Value, int Minute, long Records)>>
        GroupRowsAsync(NpgsqlDataSource database)
    {
        await using var command = database.CreateCommand(
            """
            SELECT 'minute', dimension, name, value, extract(minute FROM minute)::int, records
            FROM storage.log_group_count_minute
            UNION ALL
            SELECT 'hour', dimension, name, value, 0, records FROM storage.log_group_count_hour
            ORDER BY 1 DESC, 2, 3, 4
            """);
        await using var reader = await command.ExecuteReaderAsync();
        var rows = new List<(string, int, string, string?, int, long)>();

        while (await reader.ReadAsync())
        {
            rows.Add((
                reader.GetString(0),
                reader.GetInt16(1),
                reader.GetString(2),
                reader.IsDBNull(3) ? null : reader.GetString(3),
                reader.GetInt32(4),
                reader.GetInt64(5)));
        }

        return rows;
    }

    private static async Task<List<(int Bucket, long Records, double Total, double Least, double Most)>>
        NumberRowsAsync(NpgsqlDataSource database)
    {
        await using var command = database.CreateCommand(
            "SELECT bucket, records, total, least, most FROM storage.log_number_hour ORDER BY bucket");
        await using var reader = await command.ExecuteReaderAsync();
        var rows = new List<(int, long, double, double, double)>();

        while (await reader.ReadAsync())
        {
            rows.Add((
                reader.GetInt32(0),
                reader.GetInt64(1),
                reader.GetDouble(2),
                reader.GetDouble(3),
                reader.GetDouble(4)));
        }

        return rows;
    }

    private static LogRecord Log(
        DateTimeOffset at,
        string? host,
        params (string Key, string Value)[] attributes) =>
        new(
            Timestamp: at,
            ObservedTimestamp: at,
            Severity: LogSeverity.Information,
            SeverityText: null,
            Body: "work done",
            ServiceName: "orders",
            Environment: "production",
            TraceId: null,
            SpanId: null,
            Attributes: attributes.ToDictionary(attribute => attribute.Key, attribute => attribute.Value),
            ResourceAttributes: new Dictionary<string, string>())
        {
            HostName = host,
        };

    private async Task<NpgsqlDataSource> CreateAsync()
    {
        var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        var partitions = new LogPartitions(database, TimeProvider.System, NullLogger<LogPartitions>.Instance);
        await partitions.EnsureAsync(_hour, default);

        return database;
    }
}
