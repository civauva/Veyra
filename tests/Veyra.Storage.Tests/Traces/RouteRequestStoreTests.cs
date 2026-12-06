using System.Diagnostics;
using System.Text.Json;
using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using Veyra.Core.Traces;
using Veyra.Storage.Traces;
using Veyra.Testing;
using static Veyra.Storage.Tests.Traces.SpanStoreTests;

namespace Veyra.Storage.Tests.Traces;

/// <summary>
/// A route's page reads its requests and what each called (ADR 0058). These tests prove the requests are a route's
/// server spans, newest first and bounded, with their filters; that each request's calls are its service's own client
/// spans while it ran, named by the service that answered; and that span counts come from the counts per trace.
/// </summary>
[Collection(PostgresGroup.Name)]
public class RouteRequestStoreTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _day = new(2026, 11, 9, 0, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task ListRequestsAsync_Route_ReadsItsServerSpansNewestFirstUpToTheLimit()
    {
        await using var database = await CreateAsync();
        await TestStores.Spans(database).WriteAsync(
        [
            Request(1, _day.AddHours(8), "/orders", 120, code: "200"),
            Request(2, _day.AddHours(9), "/orders", 900, SpanStatus.Error, "500"),
            Request(3, _day.AddHours(10), "/orders", 300, code: "200"),
            Request(4, _day.AddHours(11), "/health", 2),
            Request(5, _day.AddHours(11), "/orders", 50) with { ServiceName = "orders" },
        ],
        default);
        var store = new RouteRequestStore(database);
        var query = new RouteRequestQuery(_day, _day.AddDays(1), "payments", "/orders", "GET");

        var newest = await store.ListRequestsAsync(query, 2, default);
        var failed = await store.ListRequestsAsync(query with { FailedOnly = true }, 100, default);
        var slow = await store.ListRequestsAsync(query with { MinDuration = TimeSpan.FromMilliseconds(250) }, 100, default);

        Assert.Equal([Trace(3), Trace(2)], newest.Select(request => request.TraceId));
        Assert.Equal(
            new RouteRequest(Trace(2), Id(2), _day.AddHours(9), TimeSpan.FromMilliseconds(900), true, 500, "payments-1",
                "production"),
            Assert.Single(failed));
        Assert.Equal([Trace(3), Trace(2)], slow.Select(request => request.TraceId));
    }

    [Fact]
    public async Task ListRequestsAsync_RareRouteOfABusyServiceOverAMonth_ReadsOnlyThatRoutesSpans()
    {
        await using var database = await CreateAsync();
        var spans = Enumerable.Range(1, 5_000)
            .Select(trace => Request(trace, _day.AddHours(1).AddSeconds(trace), "/orders", 20))
            .Concat(Enumerable.Range(5_001, 3).Select(trace => Request(trace, _day.AddHours(2 + trace - 5_001), "/refunds", 80)))
            .ToList();
        await TestStores.Spans(database).WriteAsync(spans, default);
        await AnalyzeAsync(database);
        var store = new RouteRequestStore(database);
        var query = new RouteRequestQuery(_day.AddDays(-30), _day.AddDays(1), "payments", "/refunds", "GET");

        var watch = Stopwatch.StartNew();
        var requests = await store.ListRequestsAsync(query, 2_000, default);
        watch.Stop();

        await using var command = store.CreateRequestsCommand(query, 2_000);
        var read = await RowsReadAsync(database, command);

        // Three requests among five thousand of the same service: the read touches the route's rows, not the service's
        // (ADR 0058), so a rare route costs what it has, however busy its service is.
        Assert.Equal([Trace(5_003), Trace(5_002), Trace(5_001)], requests.Select(request => request.TraceId));
        Assert.InRange(read, 3, 10);
        Assert.True(watch.Elapsed < TimeSpan.FromSeconds(1), $"The read took {watch.Elapsed.TotalMilliseconds} ms.");
    }

    [Fact]
    public async Task ListCallsAsync_Request_AddsUpItsOwnCallsPerTargetNamedByTheServiceThatAnswered()
    {
        await using var database = await CreateAsync();
        var start = _day.AddHours(8);
        await TestStores.Spans(database).WriteAsync(
        [
            Request(1, start, "/orders", 500),
            .. Enumerable.Range(0, 3).Select(call => Client(1, 100 + call, start.AddMilliseconds(call), 4,
                ("db.query.summary", "SELECT customers"))),
            Client(1, 150, start.AddMilliseconds(10), 300, ("server.address", "payments-api")),
            Span(Trace(1), Id(151), Id(150), "POST /charges", start.AddMilliseconds(11), 290) with
            {
                Kind = SpanKind.Server,
                ServiceName = "payments-api",
            },
            Client(1, 160, start.AddMilliseconds(400), 20, ("server.address", "psp.example.com")),

            // Another service's client span in the same trace is not the request's.
            Client(1, 170, start.AddMilliseconds(12), 50, ("db.statement", "SELECT charges")) with
            {
                ServiceName = "payments-api",
                ParentSpanId = Id(151),
            },
        ],
        default);
        var store = new RouteRequestStore(database);
        var requests = await store.ListRequestsAsync(
            new RouteRequestQuery(_day, _day.AddDays(1), "payments", "/orders"),
            10,
            default);

        var calls = await store.ListCallsAsync("payments", requests, default);

        Assert.Equal(
            [
                new RequestCall(Id(1), RouteCallKind.Http, "POST /charges", "payments-api", 1,
                    TimeSpan.FromMilliseconds(300), false),
                new RequestCall(Id(1), RouteCallKind.Http, "psp.example.com", null, 1,
                    TimeSpan.FromMilliseconds(20), false),
                new RequestCall(Id(1), RouteCallKind.Database, "SELECT customers", null, 3,
                    TimeSpan.FromMilliseconds(12), true),
            ],
            calls.OrderByDescending(call => call.Duration));
    }

    [Fact]
    public async Task CountSpansAsync_Traces_AreCountedFromTheCountsPerTrace()
    {
        await using var database = await CreateAsync();
        var start = _day.AddHours(8);
        await TestStores.Spans(database).WriteAsync(
        [
            Request(1, start, "/orders", 500),
            Client(1, 101, start, 4, ("db.statement", "SELECT 1")),
            Client(1, 102, start, 4, ("db.statement", "SELECT 2")),
            Request(2, start, "/orders", 500),
        ],
        default);

        var counts = await new RouteRequestStore(database).CountSpansAsync(
            [Trace(1), Trace(2), Trace(3)],
            start,
            start.AddSeconds(1),
            default);

        Assert.Equal(new Dictionary<string, int> { [Trace(1)] = 3, [Trace(2)] = 1 }, counts);
    }

    private static Span Request(
        int trace,
        DateTimeOffset start,
        string route,
        int milliseconds,
        SpanStatus status = SpanStatus.Unset,
        string? code = null) =>
        Span(Trace(trace), Id(trace), null, $"GET {route}", start, milliseconds, status) with
        {
            Attributes = code is null
                ? new Dictionary<string, string> { ["http.route"] = route, ["http.request.method"] = "GET" }
                : new Dictionary<string, string>
                {
                    ["http.route"] = route,
                    ["http.request.method"] = "GET",
                    ["http.response.status_code"] = code,
                },
            ResourceAttributes = new Dictionary<string, string>
            {
                ["service.name"] = "payments",
                ["service.instance.id"] = "payments-1",
            },
        };

    private static Span Client(
        int trace,
        int id,
        DateTimeOffset start,
        int milliseconds,
        (string Key, string Value) attribute) =>
        Span(Trace(trace), Id(id), Id(trace), "call", start, milliseconds) with
        {
            Attributes = new Dictionary<string, string> { [attribute.Key] = attribute.Value },
        };

    private static async Task AnalyzeAsync(NpgsqlDataSource database)
    {
        await using var analyze = database.CreateCommand("ANALYZE storage.span");
        await analyze.ExecuteNonQueryAsync();
    }

    /// <summary>
    /// How many rows of the tables a command reads, from <c>EXPLAIN ANALYZE</c>: the rows each scan returned and the
    /// rows it read and threw away, over every loop.
    /// </summary>
    private static async Task<long> RowsReadAsync(NpgsqlDataSource database, NpgsqlCommand command)
    {
        await using var explain = database.CreateCommand("EXPLAIN (ANALYZE, FORMAT JSON) " + command.CommandText);

        foreach (NpgsqlParameter parameter in command.Parameters)
        {
            explain.Parameters.Add(parameter.Clone());
        }

        using var document = JsonDocument.Parse((string)(await explain.ExecuteScalarAsync())!);

        return Read(document.RootElement[0].GetProperty("Plan"));

        static long Read(JsonElement node)
        {
            var rows = 0L;

            if (node.TryGetProperty("Relation Name", out _))
            {
                var loops = node.GetProperty("Actual Loops").GetInt64();
                rows += (long)node.GetProperty("Actual Rows").GetDouble() * loops;

                foreach (var removed in new[] { "Rows Removed by Filter", "Rows Removed by Index Recheck" })
                {
                    if (node.TryGetProperty(removed, out var count))
                    {
                        rows += (long)count.GetDouble() * loops;
                    }
                }
            }

            if (node.TryGetProperty("Plans", out var children))
            {
                foreach (var child in children.EnumerateArray())
                {
                    rows += Read(child);
                }
            }

            return rows;
        }
    }

    private async Task<NpgsqlDataSource> CreateAsync()
    {
        var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        await new SpanPartitions(database, TimeProvider.System, NullLogger<SpanPartitions>.Instance)
            .EnsureAsync(_day, default);

        return database;
    }
}
