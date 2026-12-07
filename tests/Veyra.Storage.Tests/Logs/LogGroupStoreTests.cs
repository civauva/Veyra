using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Veyra.Core.LogQueries;
using Veyra.Core.Telemetry;
using Veyra.Storage.Logs;
using Veyra.Testing;

namespace Veyra.Storage.Tests.Logs;

/// <summary>
/// Groupings (ADR 0060, section 8): by service, environment, and level from the log counts, by a host or a chosen
/// property from the group counts, a chosen number's measures from its sketches, and anything else from the lines over
/// at most a day. Every source gives what the lines give.
/// </summary>
[Collection(PostgresGroup.Name)]
public class LogGroupStoreTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _day = new(2026, 11, 9, 0, 0, 0, TimeSpan.Zero);

    // Not on whole minutes, so the edges are read from the lines.
    private static readonly DateTimeOffset _from = _day.AddSeconds(10);
    private static readonly DateTimeOffset _to = _day.AddHours(23).AddMinutes(30).AddSeconds(5);

    [Fact]
    public async Task GroupAsync_ByAChosenProperty_CountsFromTheCountsAsTheLinesDo()
    {
        await using var database = await CreateAsync();
        var properties = await ChooseAsync(database);
        await new LogStore(database, properties).WriteAsync(
            [
                Log(_day.AddSeconds(5), ("Tenant", "acme")),
                Log(_day.AddSeconds(30), ("Tenant", "acme")),
                Log(_day.AddMinutes(1), ("Tenant", "acme")),
                Log(_day.AddHours(11).AddMinutes(20), ("Tenant", "acme")),
                Log(_day.AddHours(11).AddMinutes(21), ("Tenant", "globex")),
                Log(_day.AddHours(11).AddMinutes(22)),
                Log(_day.AddHours(23).AddMinutes(30).AddSeconds(1), ("Tenant", "globex")),
            ],
            default);
        var request = Request("| count by Tenant");

        var counted = new LogGroupStore(database, properties);
        var read = new LogGroupStore(database);

        Assert.Equal(LogGroupSource.Counts, await counted.SourceAsync(request, default));
        Assert.Equal(LogGroupSource.Records, await read.SourceAsync(request, default));

        var fromCounts = await counted.GroupAsync(request, default);
        var fromLines = await read.GroupAsync(request, default);

        Assert.Equal([("acme", 3L), ("globex", 2L)], Groups(fromCounts));
        Assert.Equal(Groups(fromLines), Groups(fromCounts));
        Assert.Equal(Buckets(fromLines), Buckets(fromCounts));
        Assert.Equal(5, fromCounts.Total);
        Assert.Null(fromCounts.Rest);
        Assert.Equal(24, fromCounts.Buckets.Count);
        Assert.Equal([2L, 0L], fromCounts.Buckets[0].Records);
    }

    [Fact]
    public async Task GroupAsync_ByServiceAndLevel_ReadsTheLogCounts()
    {
        await using var database = await CreateAsync();
        await new LogStore(database).WriteAsync(
            [
                Log(_day.AddHours(1)) with { ServiceName = "billing", Severity = LogSeverity.Error },
                Log(_day.AddHours(2)) with { ServiceName = "billing", Severity = LogSeverity.Error },
                Log(_day.AddHours(3)) with { ServiceName = "billing" },
                Log(_day.AddHours(4)),
            ],
            default);
        var store = new LogGroupStore(database);
        var request = Request("env:production | count by service, level");

        Assert.Equal(LogGroupSource.Counts, await store.SourceAsync(request, default));

        var result = await store.GroupAsync(request, default);

        Assert.Equal(
            [("billing · Error", 2L), ("billing · Information", 1L), ("orders · Information", 1L)],
            Groups(result));
    }

    [Fact]
    public async Task GroupAsync_MoreGroupsThanListed_SumsTheRest()
    {
        await using var database = await CreateAsync();
        var properties = await ChooseAsync(database);
        var many = LogGroupRequest.MaxGroups + 5;

        // Tenant t-0 has the most lines, then t-1, and so on; the last five are the rest.
        await new LogStore(database, properties).WriteAsync(
            [
                .. Enumerable.Range(0, many).SelectMany(tenant => Enumerable
                    .Range(0, many - tenant)
                    .Select(_ => Log(_day.AddHours(5), ("Tenant", $"t-{tenant:00}")))),
            ],
            default);

        var result = await new LogGroupStore(database, properties).GroupAsync(Request("| count by Tenant"), default);

        Assert.Equal(LogGroupRequest.MaxGroups, result.Groups.Count);
        Assert.Equal("t-00", result.Groups[0].Values[0]);
        Assert.Equal(many, result.Groups[0].Records);
        Assert.Equal(1 + 2 + 3 + 4 + 5, result.Rest!.Records);
        Assert.Equal(1L + 2 + 3 + 4 + 5, result.Buckets[5].Rest);
        Assert.False(result.MoreValues);
    }

    [Fact]
    public async Task GroupAsync_MeasureOfAChosenNumber_ReadsTheSketchesAsTheLinesDo()
    {
        await using var database = await CreateAsync();
        var properties = await ChooseAsync(database);
        var elapsed = Enumerable.Range(1, 200).Select(index => index * 3.7).ToList();
        await new LogStore(database, properties).WriteAsync(
            [
                .. elapsed.Select((value, index) => Log(
                    _day.AddSeconds(5).AddMinutes(index * 7),
                    ("Elapsed", value.ToString(System.Globalization.CultureInfo.InvariantCulture)))),
                Log(_day.AddHours(3), ("Elapsed", "slow")),
            ],
            default);
        var request = Request("| p95 of Elapsed");

        var counted = new LogGroupStore(database, properties);
        var read = new LogGroupStore(database);

        Assert.Equal(LogGroupSource.Counts, await counted.SourceAsync(request, default));

        var fromCounts = (await counted.GroupAsync(request, default)).Groups.Single();
        var fromLines = (await read.GroupAsync(request, default)).Groups.Single();
        var inWindow = elapsed.Where((_, index) => _day.AddSeconds(5).AddMinutes(index * 7) >= _from).ToList();

        Assert.Equal(inWindow.Count, fromCounts.Records);
        Assert.Equal(fromLines.Measure!.Count, fromCounts.Measure!.Count);
        Assert.Equal(inWindow.Max(), fromCounts.Measure.Max, 6);
        Assert.Equal(inWindow.Average(), fromCounts.Measure.Avg, 6);
        Assert.Equal(fromLines.Measure.P95, fromCounts.Measure.P95, 6);
        Assert.InRange(fromCounts.Measure.P95, inWindow.Order().ElementAt(189) * 0.978, inWindow.Max());
    }

    [Fact]
    public async Task GroupAsync_ByHost_ReadsTheGroupCounts()
    {
        await using var database = await CreateAsync();
        await new LogStore(database).WriteAsync(
            [
                Log(_day.AddHours(2)) with { HostName = "web-1" },
                Log(_day.AddHours(2)) with { HostName = "web-1" },
                Log(_day.AddHours(2)) with { HostName = "web-2" },
                Log(_day.AddHours(2)),
            ],
            default);
        var store = new LogGroupStore(database);
        var request = Request("| count by host");

        Assert.Equal(LogGroupSource.Counts, await store.SourceAsync(request, default));
        Assert.Equal([("web-1", 2L), ("web-2", 1L)], Groups(await store.GroupAsync(request, default)));
    }

    [Fact]
    public async Task SourceAsync_PropertyNotChosen_ReadsTheLinesOfADayAtMost()
    {
        await using var database = await CreateAsync();
        var store = new LogGroupStore(database, await ChooseAsync(database));

        Assert.Equal(LogGroupSource.Records, await store.SourceAsync(Request("| count by Region"), default));
        Assert.Null(await store.SourceAsync(
            Request("| count by Region") with { Query = Window() with { To = _day.AddHours(25) } },
            default));
        Assert.Null(await store.SourceAsync(
            Request("| count by Tenant") with { Query = Window() with { From = _day.AddDays(-2), To = _to } },
            default));
    }

    private static LogGroupRequest Request(string text)
    {
        var parse = LogQueryParser.Parse(text);
        Assert.Null(parse.Error);

        return new LogGroupRequest(Window() with { Condition = parse.Root }, parse.Stage!, TimeSpan.FromHours(1));
    }

    private static LogQuery Window() => new(_from, _to, null, null, null, null, 100, null);

    private static List<(string Values, long Records)> Groups(LogGroupResult result) =>
        [.. result.Groups.Select(group => (string.Join(" · ", group.Values), group.Records))];

    private static List<(DateTimeOffset Start, string Records, long Others)> Buckets(LogGroupResult result) =>
        [.. result.Buckets.Select(bucket => (bucket.Start, string.Join(",", bucket.Records), bucket.Rest))];

    /// <summary>Chooses Tenant and Elapsed the day before the lines, and starts the counts then.</summary>
    private static async Task<LogIndexedProperties> ChooseAsync(NpgsqlDataSource database)
    {
        var properties = new LogIndexedProperties(database, new FakeTimeProvider(_day.AddDays(-1)));
        await properties.PinAsync("Tenant", LogPropertyKind.Text, "ada", default);
        await properties.PinAsync("Elapsed", LogPropertyKind.Number, "ada", default);

        return properties;
    }

    private static LogRecord Log(DateTimeOffset at, params (string Key, string Value)[] attributes) =>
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
            ResourceAttributes: new Dictionary<string, string>());

    private async Task<NpgsqlDataSource> CreateAsync()
    {
        var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        var partitions = new LogPartitions(database, TimeProvider.System, NullLogger<LogPartitions>.Instance);
        await partitions.EnsureAsync(_day, default);

        await using var started = database.CreateCommand("UPDATE storage.log_group_counts_started SET started = $1");
        started.Parameters.AddWithValue(_day.AddDays(-1));
        await started.ExecuteNonQueryAsync();

        return database;
    }
}
