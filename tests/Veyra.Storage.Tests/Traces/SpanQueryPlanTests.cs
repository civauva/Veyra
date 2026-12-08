using System.Text.RegularExpressions;
using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using Veyra.Core.Traces;
using Veyra.Storage.Traces;
using Veyra.Testing;

namespace Veyra.Storage.Tests.Traces;

/// <summary>
/// The trace queries meet their budgets by design (ADR 0014): the list reads only the root-span indexes of the days in
/// its window, and a trace is found through the trace ID index. These tests read the plans PostgreSQL makes, so a
/// change that loses an index or a partition bound fails here, not in production.
/// </summary>
[Collection(PostgresGroup.Name)]
public class SpanQueryPlanTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _today = new(2026, 11, 9, 0, 0, 0, TimeSpan.Zero);

    // As on a real installation, the tables are too large to read whole, so PostgreSQL picks indexes.
    private static readonly (string, string)[] _largeTables = [("enable_seqscan", "off")];

    [Fact]
    public async Task CreateRootsCommand_LastHour_ReadsOnlyTodaysRootIndex()
    {
        await using var database = await CreateWeekAsync();
        var store = TestStores.Spans(database);
        var query = new TraceQuery(_today.AddHours(11), _today.AddHours(12));

        await using var command = store.CreateRootsCommand(query, "trace_id, name, duration_us", 51, paged: true);
        var plan = await QueryPlan.ExplainAsync(database, command, _largeTables);

        Assert.Equal(["span_20261109"], plan.Relations.Distinct());
        Assert.NotEmpty(plan.Indexes);
        Assert.All(plan.Indexes, index => Assert.Contains("_start_time_span_id_", index, StringComparison.Ordinal));
    }

    [Fact]
    public async Task CreateSpreadRootsCommand_AWeek_ReadsEachSlotThroughTheRootIndex()
    {
        await using var database = await CreateWeekAsync();
        var store = TestStores.Spans(database);
        var query = new TraceQuery(_today.AddDays(-6), _today.AddDays(1));

        await using var command = store.CreateSpreadRootsCommand(query, "trace_id, start_time, duration_us, status");
        var plan = await QueryPlan.ExplainAsync(database, command, _largeTables);

        // The newest roots, and, when the week holds more, a few of each slot of it: never a whole day read.
        Assert.NotEmpty(plan.Indexes);
        Assert.All(plan.Indexes, index => Assert.Contains("_start_time_span_id_", index, StringComparison.Ordinal));
    }

    [Fact]
    public async Task CreateRouteCallsCommand_OneServiceLastHour_ReadsItsRequestsAndTheirCallsByIndex()
    {
        await using var database = await CreateWeekAsync();
        var store = TestStores.Spans(database);
        var query = new TraceQuery(_today.AddHours(11), _today.AddHours(12), Services: ["payments"]);

        await using var command = store.CreateRouteCallsCommand(query, 2_000);
        var plan = await QueryPlan.ExplainAsync(database, command, _largeTables);

        // The newest requests of the service, then its calls while each ran, through the service or the trace index:
        // never a whole day (VEY-99).
        Assert.Equal(["span_20261109"], plan.Relations.Distinct());
        Assert.Contains(plan.Indexes, index => index.Contains("service_name", StringComparison.Ordinal));
        Assert.Equal(plan.Relations.Count, plan.Indexes.Count);
        Assert.All(
            plan.Indexes,
            index => Assert.True(
                index.Contains("service_name", StringComparison.Ordinal)
                    || index.Contains("trace_id", StringComparison.Ordinal),
                index));
    }

    [Fact]
    public async Task CreateRootsCommand_OneServiceOverAWeek_ReadsTheServiceRootIndexOfEachDay()
    {
        await using var database = await CreateWeekAsync();
        var store = TestStores.Spans(database);
        var query = new TraceQuery(_today.AddDays(-6), _today.AddDays(1), Services: ["payments"], FailedOnly: true);

        await using var command = store.CreateRootsCommand(
            query,
            "start_time, duration_us, status",
            20_000,
            paged: false);
        var plan = await QueryPlan.ExplainAsync(database, command, _largeTables);

        Assert.Equal(7, plan.Relations.Distinct().Count());
        Assert.DoesNotContain(plan.Relations, relation => relation.EndsWith("_default", StringComparison.Ordinal));
        Assert.NotEmpty(plan.Indexes);
        Assert.All(plan.Indexes, index => Assert.Contains("service_name", index, StringComparison.Ordinal));
    }

    [Fact]
    public async Task CreateRootsCommand_WorstOrderOverAWeek_ReadsTheWorstFirstIndexOfEachDayInOrder()
    {
        await using var database = await CreateWeekAsync();
        var store = TestStores.Spans(database);
        var query = new TraceQuery(
            _today.AddDays(-6),
            _today.AddDays(1),
            Sort: TraceSort.Worst,
            After: Cursor(TraceSort.Worst));

        await using var command = store.CreateRootsCommand(
            query,
            "trace_id, span_id, name, service_name, environment, start_time, duration_us, status",
            51,
            paged: true);

        // Without a sort the plan must read the roots in order, which only the worst-first index can do; a week is too
        // many roots to sort for each page on a real installation.
        var plan = await QueryPlan.ExplainAsync(database, command, [.. _largeTables, ("enable_sort", "off")]);

        Assert.Equal(7, plan.Relations.Distinct().Count());
        Assert.NotEmpty(plan.Indexes);
        Assert.All(plan.Indexes, index => Assert.Contains("_expr_duration_us_", index, StringComparison.Ordinal));
    }

    [Theory]
    [InlineData("duration", "^span_[0-9]{8}_duration_us_trace_id_span_id")]
    [InlineData("-duration", "^span_[0-9]{8}_duration_us_trace_id_span_id")]
    [InlineData("status", "_expr_duration_us_")]
    [InlineData("start", "^span_[0-9]{8}_start_time_span_id_")]
    [InlineData("name", "^span_[0-9]{8}_(name_start_time|start_time)_span_id_")]
    [InlineData("-name", "^span_[0-9]{8}_(name_start_time|start_time)_span_id_")]
    [InlineData("service", "^span_[0-9]{8}_(service_name_start_time|start_time)_span_id_")]
    [InlineData("-service", "^span_[0-9]{8}_(service_name_start_time|start_time)_span_id_")]
    public async Task CreateRootsCommand_EveryIndexedOrderOverAWeek_ReadsItsIndexOfEachDayInOrder(
        string order,
        string index)
    {
        await using var database = await CreateWeekAsync();
        var store = TestStores.Spans(database);
        Assert.True(TraceSort.TryParse(order, out var sort));
        var query = new TraceQuery(_today.AddDays(-6), _today.AddDays(1), Sort: sort, After: Cursor(sort!));

        await using var command = store.CreateRootsCommand(
            query,
            "trace_id, span_id, name, service_name, environment, start_time, duration_us, status",
            51,
            paged: true);

        // Without a sort of the window the plan must read the roots in order, which only the order's index can do. The
        // first part of a page by name or service has one name or service, which the newest-first index also reads in
        // order; the sort of the two parts' few rows is allowed.
        var plan = await QueryPlan.ExplainAsync(database, command, [.. _largeTables, ("enable_sort", "off")]);

        Assert.Equal(7, plan.Relations.Distinct().Count());
        Assert.NotEmpty(plan.Indexes);
        Assert.All(plan.Indexes, used => Assert.Matches(index, used));
    }

    [Fact]
    public async Task CreateRootsCommand_SpanCountOrder_ReadsTheNewestRootsThenEachCountByIndex()
    {
        await using var database = await CreateWeekAsync();
        var store = TestStores.Spans(database);
        var sort = new TraceSort(TraceSortKey.Spans, true);
        var query = new TraceQuery(_today.AddHours(11), _today.AddHours(12), Sort: sort, After: Cursor(sort));

        await using var command = store.CreateRootsCommand(
            query,
            "trace_id, span_id, name, service_name, environment, start_time, duration_us, status, spans",
            51,
            paged: true);
        var plan = await QueryPlan.ExplainAsync(database, command, _largeTables);

        // The newest roots of the hour through the newest-first index, and each count through the count index, of the
        // days its spans can have started on and of the default partition: never all of a day's spans or counts.
        Assert.Equal(plan.Relations.Count, plan.Indexes.Count);
        Assert.Contains(plan.Indexes, used => Regex.IsMatch(used, "^span_[0-9]{8}_start_time_span_id_"));
        Assert.Contains(plan.Indexes, used => Regex.IsMatch(used, "^trace_spans_[0-9]{8}_trace_id_day_"));
        Assert.All(
            plan.Indexes,
            used => Assert.Matches(
                "^(span_[0-9]{8}_start_time_span_id_|trace_spans_(default|[0-9]{8})_trace_id_day_)",
                used));
    }

    [Fact]
    public async Task CreateFiguresCommand_LastHour_ReadsOnlyTodaysRootIndexes()
    {
        await using var database = await CreateWeekAsync();
        var store = TestStores.Spans(database);
        var query = new TraceQuery(_today.AddHours(11), _today.AddHours(12), Services: ["payments"]);

        await using var command = store.CreateFiguresCommand(query, TimeSpan.FromMilliseconds(120));
        var plan = await QueryPlan.ExplainAsync(database, command, _largeTables);

        Assert.Equal(["span_20261109"], plan.Relations.Distinct());
        Assert.NotEmpty(plan.Indexes);
        Assert.All(plan.Indexes, index => Assert.Contains("service_name", index, StringComparison.Ordinal));
    }

    [Fact]
    public async Task CreateRootsCommand_ChildSpanAttributeOverAWeek_ProbesEachNewestTraceThroughTheTraceIndex()
    {
        await using var database = await CreateWeekAsync();
        var store = TestStores.Spans(database);
        var query = new TraceQuery(
            _today.AddDays(-6),
            _today.AddDays(1),
            Services: ["payments"],
            SpanAttributes: [new("db.query.summary", "SELECT orders")]);

        await using var command = store.CreateRootsCommand(query, "trace_id, name, duration_us", 51, paged: true);
        var plan = await QueryPlan.ExplainAsync(database, command, _largeTables);

        AssertProbedByTrace(plan);
    }

    [Fact]
    public async Task CreateCountCommand_ChildSpanAttribute_ProbesEachNewestTraceThroughTheTraceIndex()
    {
        await using var database = await CreateWeekAsync();
        var store = TestStores.Spans(database);
        var query = new TraceQuery(
            _today.AddHours(11),
            _today.AddHours(12),
            SpanAttributes: [new("server.address", "db-01")]);

        await using var command = store.CreateCountCommand(query);
        var plan = await QueryPlan.ExplainAsync(database, command, _largeTables);

        AssertProbedByTrace(plan);
    }

    [Fact]
    public async Task CreateCountCommand_ExploreTermsOverAWeek_CountsFromTheWindowsDaysIndexesAlone()
    {
        await using var database = await CreateWeekAsync();
        var store = TestStores.Spans(database);
        var query = new TraceQuery(
            _today.AddDays(-6),
            _today.AddDays(1),
            Hosts: ["web-1"],
            Words: ["checkout"]);

        await using var command = store.CreateCountCommand(query);
        var plan = await QueryPlan.ExplainAsync(database, command, _largeTables);

        // Explore's tab counts with one statement over the window's indexes: no percentiles, no period before
        // (ADR 0058).
        Assert.Equal(7, plan.Relations.Distinct().Count());
        Assert.DoesNotContain(plan.Relations, relation => relation.EndsWith("_default", StringComparison.Ordinal));
        Assert.Equal(plan.Relations.Count, plan.Indexes.Count);
        Assert.DoesNotContain("percentile", command.CommandText, StringComparison.Ordinal);
    }

    [Fact]
    public async Task CreateFiguresCommand_ExploreTermsOverAWeek_ReadsOnlyTheWindowsDaysByIndex()
    {
        await using var database = await CreateWeekAsync();
        var store = TestStores.Spans(database);
        var query = new TraceQuery(
            _today.AddDays(-6),
            _today.AddDays(1),
            Hosts: ["web-1"],
            TraceId: SpanStoreTests.Trace(3),
            Words: ["checkout", "POST /orders"]);

        await using var command = store.CreateFiguresCommand(query, TimeSpan.FromMilliseconds(120));
        var plan = await QueryPlan.ExplainAsync(database, command, _largeTables);

        // Explore's host, trace, and words narrow the roots the window's indexes find; they never widen the read
        // (ADR 0058).
        Assert.Equal(7, plan.Relations.Distinct().Count());
        Assert.DoesNotContain(plan.Relations, relation => relation.EndsWith("_default", StringComparison.Ordinal));
        Assert.Equal(plan.Relations.Count, plan.Indexes.Count);
    }

    [Fact]
    public async Task CreateTraceCommand_KnownDays_ReadsTheTraceIndexOfThoseDaysOnly()
    {
        await using var database = await CreateWeekAsync();
        var store = TestStores.Spans(database);

        await using var command = store.CreateTraceCommand(
            Convert.FromHexString(SpanStoreTests.Trace(3)),
            _today.AddDays(-2),
            _today.AddDays(1));
        var plan = await QueryPlan.ExplainAsync(database, command, _largeTables);

        Assert.Equal(["span_20261107", "span_20261108", "span_20261109"], plan.Relations.Distinct().Order());
        Assert.All(plan.Indexes, index => Assert.Contains("trace_id", index, StringComparison.Ordinal));
    }

    [Fact]
    public async Task CreateRequestsCommand_OneRouteLastHour_ReadsTheServiceIndexOfTodayOnly()
    {
        await using var database = await CreateWeekAsync();
        var store = new RouteRequestStore(database);
        var query = new RouteRequestQuery(_today.AddHours(11), _today.AddHours(12), "payments", "/payments", "POST");

        await using var command = store.CreateRequestsCommand(query, 20_000);
        var plan = await QueryPlan.ExplainAsync(database, command, _largeTables);

        // A route's requests are read newest first through the service's time index, never a whole day (ADR 0058).
        Assert.Equal(["span_20261109"], plan.Relations.Distinct());
        Assert.NotEmpty(plan.Indexes);
        Assert.All(plan.Indexes, index => Assert.Contains("service_name", index, StringComparison.Ordinal));
    }

    [Fact]
    public async Task CreateRequestsCommand_RareRouteOverAWeek_ReadsTheRouteIndexOfEachDay()
    {
        await using var database = await CreateWeekAsync();
        var store = new RouteRequestStore(database);
        var query = new RouteRequestQuery(_today.AddDays(-6), _today.AddDays(1), "payments", "/refunds", "POST");

        await using var command = store.CreateRequestsCommand(query, 20_000);
        var plan = await QueryPlan.ExplainAsync(database, command, _largeTables);

        // A route the service rarely answers is reached through its own index, newest first, never by walking every
        // span of the service (ADR 0058): the read costs what the route has, however busy the service is.
        Assert.Equal(7, plan.Relations.Distinct().Count());
        Assert.NotEmpty(plan.Indexes);
        Assert.All(plan.Indexes, index => Assert.Matches("^span_[0-9]{8}_service_name_coalesce_start_time_", index));
    }

    [Fact]
    public async Task CreateCallsCommand_Requests_ReadTheirCallsThroughTheTraceIndex()
    {
        await using var database = await CreateWeekAsync();
        var store = new RouteRequestStore(database);
        var requests = Enumerable.Range(0, 12)
            .Select(i => new RouteRequest(
                SpanStoreTests.Trace((6 * 24 * 12) + 132 + i),
                SpanStoreTests.Id(1),
                _today.AddHours(11).AddMinutes(i * 5),
                TimeSpan.FromMilliseconds(120),
                false,
                200,
                null,
                "production"))
            .ToList();

        await using var command = store.CreateCallsCommand("payments", requests);
        var plan = await QueryPlan.ExplainAsync(database, command, _largeTables);

        Assert.Equal(["span_20261109"], plan.Relations.Distinct());
        Assert.NotEmpty(plan.Indexes);

        // Each request's calls through the trace index, or the service's calls of those few minutes through its time index,
        // as the routes of a service read them: never a whole day.
        Assert.All(
            plan.Indexes,
            index => Assert.True(
                index.Contains("trace_id", StringComparison.Ordinal)
                    || index.Contains("service_name", StringComparison.Ordinal),
                index));
    }

    [Fact]
    public async Task CreateSpanCountsCommand_Traces_ReadTheCountsOfTheirDaysByTraceId()
    {
        await using var database = await CreateWeekAsync();
        var store = new RouteRequestStore(database);

        await using var command = store.CreateSpanCountsCommand(
            [SpanStoreTests.Trace(1), SpanStoreTests.Trace(2)],
            _today.AddHours(11),
            _today.AddHours(12));
        var plan = await QueryPlan.ExplainAsync(database, command, _largeTables);

        Assert.Equal(["trace_spans_20261109"], plan.Relations.Distinct());
        Assert.All(plan.Indexes, index => Assert.Contains("trace_id", index, StringComparison.Ordinal));
    }

    // A value a request's spans carry is looked for trace by trace among the newest roots (ADR 0058): the roots
    // through a root index, the counts through the count index, and each trace's spans through the trace ID index,
    // which stops at the first span that carries it. The attribute index is never read, so a value millions of
    // spans carry costs no more than a rare one, and no day is read whole.
    private static void AssertProbedByTrace(QueryPlan plan)
    {
        Assert.Equal(plan.Relations.Count, plan.Indexes.Count);
        Assert.Contains(plan.Indexes, used => Regex.IsMatch(used, "^span_[0-9]{8}_trace_id_idx"));
        Assert.DoesNotContain(plan.Indexes, used => used.Contains("attributes", StringComparison.Ordinal));
        Assert.DoesNotContain(plan.Relations, relation => relation == "span_default");
        Assert.All(
            plan.Indexes,
            used => Assert.Matches(
                "^(span_[0-9]{8}_(name_|service_name_)?start_time_span_id_|span_[0-9]{8}_trace_id_idx"
                    + "|trace_spans_(default|[0-9]{8})_trace_id_day_)",
                used));
    }

    // A cursor in the middle of the week, with keys every order can continue from.
    private static TraceListCursor Cursor(TraceSort sort) => new(
        sort,
        _today.AddDays(-3),
        SpanStoreTests.Trace(9),
        SpanStoreTests.Id(1),
        TimeSpan.FromMilliseconds(120),
        true,
        sort.Key switch
        {
            TraceSortKey.Name => "POST /payments",
            TraceSortKey.Service => "payments",
            _ => null,
        },
        sort.Key == TraceSortKey.Spans ? 3 : 0);

    /// <summary>A week of daily partitions, a trace of three spans every few minutes, analysed.</summary>
    private async Task<NpgsqlDataSource> CreateWeekAsync()
    {
        var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        var partitions = new SpanPartitions(database, TimeProvider.System, NullLogger<SpanPartitions>.Instance);
        var spans = new List<Span>();

        for (var day = -7; day <= 1; day++)
        {
            await partitions.EnsureAsync(_today.AddDays(day), default);
        }

        for (var i = 0; i < 7 * 24 * 12; i++)
        {
            var start = _today.AddDays(-6).AddMinutes(i * 5);
            var trace = SpanStoreTests.Trace(i + 1);
            spans.Add(SpanStoreTests.Span(trace, SpanStoreTests.Id(1), null, "POST /payments", start, 120));
            spans.Add(SpanStoreTests.Span(trace, SpanStoreTests.Id(2), SpanStoreTests.Id(1), "SELECT", start, 10));
            spans.Add(SpanStoreTests.Span(trace, SpanStoreTests.Id(3), SpanStoreTests.Id(1), "GET psp", start, 90));
        }

        await TestStores.Spans(database).WriteAsync(spans, default);

        await using var analyze = database.CreateCommand("ANALYZE storage.span; ANALYZE storage.trace_spans");
        await analyze.ExecuteNonQueryAsync();

        return database;
    }
}
