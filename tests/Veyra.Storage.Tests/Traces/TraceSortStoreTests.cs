using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using Veyra.Core.Traces;
using Veyra.Storage.Traces;
using Veyra.Testing;
using static Veyra.Storage.Tests.Traces.SpanStoreTests;

namespace Veyra.Storage.Tests.Traces;

/// <summary>
/// The trace list sorts by every column, both ways, and pages each order by its own keyset (VEY-165, ADR 0057): no
/// trace is listed twice or left out across pages. The span count is kept per trace as spans arrive, and orders and
/// filters the newest traces of the window.
/// </summary>
[Collection(PostgresGroup.Name)]
public class TraceSortStoreTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _day = new(2026, 11, 9, 0, 0, 0, TimeSpan.Zero);

    private static readonly string[] _names = ["GET /a", "GET /b", "POST /c"];

    public static TheoryData<string> Orders() =>
    [
        "start", "-start", "duration", "-duration", "status", "-status", "name", "-name", "service", "-service",
        "spans", "-spans",
    ];

    [Theory]
    [MemberData(nameof(Orders))]
    public async Task ListAsync_EveryOrder_PagesWithoutDuplicatesOrGaps(string order)
    {
        await using var database = await CreateAsync();
        var store = TestStores.Spans(database);
        var traces = Traces(12);
        await store.WriteAsync([.. traces.SelectMany(trace => trace.Spans)], default);
        Assert.True(TraceSort.TryParse(order, out var sort));
        var query = new TraceQuery(_day, _day.AddDays(1), Limit: 5, Sort: sort);

        var seen = new List<string>();
        TraceListCursor? cursor = null;

        do
        {
            var page = await store.ListAsync(query with { After = cursor }, default);
            Assert.Null(page.NewestRead);
            seen.AddRange(page.Items.Select(item => item.TraceId));
            cursor = page.Next;

            if (cursor is not null)
            {
                Assert.Equal(sort, cursor.Sort);
                Assert.True(TraceListCursor.TryDecode(cursor.Encode(), sort!, out var decoded));
                cursor = decoded;
            }
        }
        while (cursor is not null);

        Assert.Equal(Expected(traces, sort!), seen);
    }

    [Fact]
    public async Task ListAsync_SpanCountFilter_KeepsTheTracesWithinItInTheirOrder()
    {
        await using var database = await CreateAsync();
        var store = TestStores.Spans(database);
        var traces = Traces(12);
        await store.WriteAsync([.. traces.SelectMany(trace => trace.Spans)], default);
        var query = new TraceQuery(_day, _day.AddDays(1), Sort: new TraceSort(TraceSortKey.Duration, true)) with
        {
            MinSpans = 2,
            MaxSpans = 3,
        };

        var page = await store.ListAsync(query, default);

        var expected = Expected(traces.Where(trace => trace.Count is >= 2 and <= 3).ToList(), query.Sort!);
        Assert.Equal(expected, page.Items.Select(item => item.TraceId));
        Assert.All(page.Items, item => Assert.InRange(item.Spans, 2, 3));
        Assert.Null(page.Next);
        Assert.Null(page.NewestRead);
    }

    [Fact]
    public async Task ListAsync_MoreTracesThanTheNewestRead_OrdersAmongTheNewestAndSaysSo()
    {
        await using var database = await CreateAsync();
        var store = new SpanStore(database, TestStores.Options) { NewestLimit = 4 };
        var traces = Traces(6);
        await store.WriteAsync([.. traces.SelectMany(trace => trace.Spans)], default);
        var sort = new TraceSort(TraceSortKey.Spans, true);

        var page = await store.ListAsync(new TraceQuery(_day, _day.AddDays(1), Sort: sort), default);

        var newest = traces
            .OrderByDescending(trace => trace.Root.Start)
            .ThenByDescending(trace => trace.Root.SpanId, StringComparer.Ordinal)
            .Take(4)
            .ToList();
        Assert.Equal(Expected(newest, sort), page.Items.Select(item => item.TraceId));
        Assert.Equal(4, page.NewestRead);
    }

    [Fact]
    public async Task FiguresAsync_SpanCountFilter_CountsAmongTheNewestAndSaysSo()
    {
        await using var database = await CreateAsync();
        var store = new SpanStore(database, TestStores.Options) { NewestLimit = 8 };
        var traces = Traces(12);
        await store.WriteAsync([.. traces.SelectMany(trace => trace.Spans)], default);
        var query = new TraceQuery(_day, _day.AddDays(1), MinSpans: 3);

        var figures = await store.FiguresAsync(query, default);

        var newest = traces
            .OrderByDescending(trace => trace.Root.Start)
            .ThenByDescending(trace => trace.Root.SpanId, StringComparer.Ordinal)
            .Take(8)
            .Where(trace => trace.Count >= 3)
            .ToList();
        Assert.Equal(newest.Count, figures.Traces);
        Assert.Equal(newest.Count(trace => trace.Root.Status == SpanStatus.Error), figures.Failed);
        Assert.Equal(newest.Select(trace => trace.Root.ServiceName).Distinct().Count(), figures.Services);
        Assert.Equal(8, figures.NewestRead);
    }

    [Fact]
    public async Task FiguresAsync_NoSpanCountFilter_CountsTheWholeWindow()
    {
        await using var database = await CreateAsync();
        var store = new SpanStore(database, TestStores.Options) { NewestLimit = 4 };
        await store.WriteAsync([.. Traces(6).SelectMany(trace => trace.Spans)], default);

        var figures = await store.FiguresAsync(new TraceQuery(_day, _day.AddDays(1)), default);

        Assert.Equal(6, figures.Traces);
        Assert.Null(figures.NewestRead);
    }

    [Fact]
    public async Task ListAsync_NotFailed_LeavesOutTheFailedTraces()
    {
        await using var database = await CreateAsync();
        var store = TestStores.Spans(database);
        var traces = Traces(12);
        await store.WriteAsync([.. traces.SelectMany(trace => trace.Spans)], default);

        var page = await store.ListAsync(new TraceQuery(_day, _day.AddDays(1), NotFailed: true), default);

        Assert.Equal(traces.Count(trace => trace.Root.Status != SpanStatus.Error), page.Items.Count);
        Assert.DoesNotContain(page.Items, item => item.Failed);
    }

    [Fact]
    public async Task WriteAsync_OneTraceInSeveralBatchesAndDays_AddsUpItsSpans()
    {
        await using var database = await CreateAsync();
        await new SpanPartitions(database, TimeProvider.System, NullLogger<SpanPartitions>.Instance)
            .EnsureAsync(_day.AddDays(1), default);
        var store = TestStores.Spans(database);
        var start = _day.AddHours(23).AddMinutes(59);
        await store.WriteAsync(
            [
                Span(Trace(1), Id(2), Id(1), "SELECT", start.AddSeconds(1), 5),
                Span(Trace(2), Id(9), null, "GET /", start, 5),
            ],
            default);
        await store.WriteAsync(
            [
                Span(Trace(1), Id(3), Id(1), "SELECT", start.AddSeconds(90), 5),
                Span(Trace(1), Id(1), null, "GET /", start, 120_000),
            ],
            default);

        var page = await store.ListAsync(
            new TraceQuery(_day, _day.AddDays(1), MinSpans: 3, Sort: new TraceSort(TraceSortKey.Spans, true)),
            default);

        var only = Assert.Single(page.Items);
        Assert.Equal(Trace(1), only.TraceId);
        Assert.Equal(3, only.Spans);
    }

    [Fact]
    public async Task ListAsync_ChildStartedBeforeItsRootsMidnight_CountsIt()
    {
        await using var database = await CreateAsync();
        await new SpanPartitions(database, TimeProvider.System, NullLogger<SpanPartitions>.Instance)
            .EnsureAsync(_day.AddDays(1), default);
        var store = TestStores.Spans(database);
        var start = _day.AddDays(1).AddMinutes(10);

        // A sender's clock a little behind puts the child on the day before its root.
        await store.WriteAsync(
            [
                Span(Trace(1), Id(1), null, "GET /", start, 50),
                Span(Trace(1), Id(2), Id(1), "SELECT", start.AddMinutes(-20), 5),
            ],
            default);

        var page = await store.ListAsync(
            new TraceQuery(_day.AddDays(1), _day.AddDays(2), Sort: new TraceSort(TraceSortKey.Spans, true)),
            default);

        Assert.Equal(2, Assert.Single(page.Items).Spans);
    }

    [Fact]
    public async Task ListAsync_BySpanCount_LeavesItsPooledConnectionAsItWas()
    {
        var connectionString = await postgres.CreateMigratedDatabaseConnectionStringAsync(new StorageMigrations());
        var builder = new NpgsqlConnectionStringBuilder(connectionString) { MaxPoolSize = 1 };
        await using var database = NpgsqlDataSource.Create(builder.ConnectionString);
        await new SpanPartitions(database, TimeProvider.System, NullLogger<SpanPartitions>.Instance)
            .EnsureAsync(_day, default);
        var store = TestStores.Spans(database);
        await store.WriteAsync([.. Traces(3).SelectMany(trace => trace.Spans)], default);
        await using var before = database.CreateCommand("SELECT current_setting('jit')");
        var jit = (string?)await before.ExecuteScalarAsync();

        // The read runs with JIT off in a transaction of its own. SET LOCAL lasts as long as its transaction, so the
        // one connection of the pool showing the setting it had says the transaction ended with the read.
        var page = await store.ListAsync(
            new TraceQuery(_day, _day.AddDays(1), Sort: new TraceSort(TraceSortKey.Spans, true)),
            default);

        await using var after = database.CreateCommand("SELECT current_setting('jit')");
        Assert.Equal(3, page.Items.Count);
        Assert.Equal(jit, (string?)await after.ExecuteScalarAsync());
    }

    /// <summary>
    /// Traces with names, services, starts, and durations that repeat, so every order breaks ties, also across a page
    /// break; some failed, and each has one to four spans.
    /// </summary>
    internal static List<(Span Root, IReadOnlyList<Span> Spans, int Count)> Traces(int count) =>
        Enumerable.Range(1, count)
            .Select(i =>
            {
                var root = Span(
                    Trace(i),
                    Id(i),
                    null,
                    _names[i % 3],
                    _day.AddHours(8).AddMinutes(i % 4),
                    (i % 3) * 100,
                    i % 5 == 0 ? SpanStatus.Error : SpanStatus.Ok) with
                {
                    ServiceName = i % 2 == 0 ? "payments" : "orders",
                };
                var children = Enumerable.Range(1, i % 4)
                    .Select(c => Span(Trace(i), Id(1_000 + (i * 10) + c), Id(i), "SELECT", root.Start, 1))
                    .ToList();

                return (root, (IReadOnlyList<Span>)[root, .. children], 1 + children.Count);
            })
            .ToList();

    /// <summary>
    /// The trace IDs in an order as ADR 0057 defines it: descending is the exact reverse of ascending; a name, a
    /// service, or a span count breaks its ties newest first when ascending.
    /// </summary>
    internal static List<string> Expected(
        IReadOnlyList<(Span Root, IReadOnlyList<Span> Spans, int Count)> traces,
        TraceSort sort)
    {
        var ascending = sort.Key switch
        {
            TraceSortKey.Start => traces
                .OrderBy(trace => trace.Root.Start)
                .ThenBy(trace => trace.Root.SpanId, StringComparer.Ordinal),
            TraceSortKey.Duration => traces
                .OrderBy(trace => trace.Root.Duration)
                .ThenBy(trace => trace.Root.TraceId, StringComparer.Ordinal)
                .ThenBy(trace => trace.Root.SpanId, StringComparer.Ordinal),
            TraceSortKey.Status => traces
                .OrderBy(trace => trace.Root.Status == SpanStatus.Error)
                .ThenBy(trace => trace.Root.Duration)
                .ThenBy(trace => trace.Root.TraceId, StringComparer.Ordinal)
                .ThenBy(trace => trace.Root.SpanId, StringComparer.Ordinal),
            TraceSortKey.Name => NewestWithin(traces.OrderBy(trace => trace.Root.Name, StringComparer.Ordinal)),
            TraceSortKey.Service => NewestWithin(
                traces.OrderBy(trace => trace.Root.ServiceName, StringComparer.Ordinal)),
            _ => NewestWithin(traces.OrderBy(trace => trace.Count)),
        };
        var ids = ascending.Select(trace => trace.Root.TraceId).ToList();

        if (sort.Descending)
        {
            ids.Reverse();
        }

        return ids;

        static IOrderedEnumerable<(Span Root, IReadOnlyList<Span> Spans, int Count)> NewestWithin(
            IOrderedEnumerable<(Span Root, IReadOnlyList<Span> Spans, int Count)> ordered) =>
            ordered
                .ThenByDescending(trace => trace.Root.Start)
                .ThenByDescending(trace => trace.Root.SpanId, StringComparer.Ordinal);
    }

    private async Task<NpgsqlDataSource> CreateAsync()
    {
        var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        await new SpanPartitions(database, TimeProvider.System, NullLogger<SpanPartitions>.Instance)
            .EnsureAsync(_day, default);

        return database;
    }
}
