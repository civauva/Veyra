using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using Veyra.Core.Traces;
using Veyra.Storage.Traces;
using Veyra.Testing;

namespace Veyra.Storage.Tests.Traces;

/// <summary>
/// Spans are stored one row each and read back as traces (ADR 0014). These tests prove a span comes back exactly as
/// written, and that the trace list pages, filters, and counts as the trace screens need.
/// </summary>
[Collection(PostgresGroup.Name)]
public class SpanStoreTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _day = new(2026, 11, 9, 0, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task WriteAsync_ThenGetTraceAsync_ReturnsEverySpanAsWritten()
    {
        await using var database = await CreateAsync();
        var store = TestStores.Spans(database);
        var root = Span(Trace(1), Id(1), null, "POST /api/checkout", _day.AddHours(10), 1840, SpanStatus.Error) with
        {
            StatusMessage = "502 from payments",
            HostName = "web-02",
            Attributes = new Dictionary<string, string> { ["http.route"] = "/api/checkout" },
            Events = [new SpanEvent(_day.AddHours(10).AddSeconds(1), "exception", Exception("Timed out"))],
            Links = [new SpanLink(Trace(9), Id(9), new Dictionary<string, string> { ["kind"] = "batch" })],
            Dropped = new SpanDropped(3, 2, 1),
        };
        var child = Span(Trace(1), Id(2), Id(1), "SELECT orders", _day.AddHours(10).AddMilliseconds(5), 12);
        await store.WriteAsync([child, root], default);

        var trace = await store.GetTraceAsync(Trace(1), around: null, default);

        Assert.Equal(2, trace.Count);
        AssertSame(root, trace[0]);
        AssertSame(child, trace[1]);
    }

    [Fact]
    public async Task GetTraceAsync_KnownTime_FindsTheTraceOnItsDayAndAnUnknownTraceIsEmpty()
    {
        await using var database = await CreateAsync();
        var store = TestStores.Spans(database);
        await store.WriteAsync([Span(Trace(1), Id(1), null, "GET /", _day.AddDays(-1).AddHours(23), 5)], default);

        Assert.Single(await store.GetTraceAsync(Trace(1), around: _day.AddHours(1), default));
        Assert.Single(await store.GetTraceAsync(Trace(1), around: null, default));
        Assert.Empty(await store.GetTraceAsync(Trace(2), around: _day, default));
    }

    [Fact]
    public async Task ListAsync_ManyTraces_PagesNewestFirstByKeyset()
    {
        await using var database = await CreateAsync();
        var store = TestStores.Spans(database);
        var roots = Enumerable.Range(1, 7)
            .Select(i => Span(Trace(i), Id(i), null, $"GET /{i}", _day.AddHours(8).AddMinutes(i % 3), 10))
            .ToList();
        await store.WriteAsync(roots, default);
        var query = new TraceQuery(_day, _day.AddDays(1), Limit: 3);

        var seen = new List<string>();
        TraceListCursor? cursor = null;

        do
        {
            var page = await store.ListAsync(query with { After = cursor }, default);
            seen.AddRange(page.Items.Select(item => item.Name));
            cursor = page.Next;
        }
        while (cursor is not null);

        var expected = roots
            .OrderByDescending(root => root.Start)
            .ThenByDescending(root => root.SpanId, StringComparer.Ordinal)
            .Select(root => root.Name);
        Assert.Equal(expected, seen);
    }

    [Fact]
    public async Task ListAsync_Filters_KeepOnlyTheMatchingRoots()
    {
        await using var database = await CreateAsync();
        var store = TestStores.Spans(database);
        var at = _day.AddHours(9);
        await store.WriteAsync(
            [
                Span(Trace(1), Id(1), null, "POST /api/checkout", at, 1800, SpanStatus.Error),
                Span(Trace(2), Id(2), null, "POST /api/checkout", at.AddMinutes(1), 90) with { ServiceName = "orders" },
                Span(Trace(3), Id(3), null, "GET /health", at.AddMinutes(2), 2) with
                {
                    Environment = "staging",
                    HostName = "web-1",
                },
                Span(Trace(4), Id(4), null, "POST /payments", at.AddMinutes(3), 400) with
                {
                    Attributes = new Dictionary<string, string> { ["http.route"] = "/payments" },
                },
                Span(Trace(5), Id(5), Id(9), "POST /api/checkout", at.AddMinutes(4), 2000, SpanStatus.Error),
            ],
            default);
        var all = new TraceQuery(_day, _day.AddDays(1));

        async Task<string[]> TracesAsync(TraceQuery query) =>
            (await store.ListAsync(query, default)).Items.Select(item => item.TraceId).Order().ToArray();

        Assert.Equal([Trace(1), Trace(2), Trace(3), Trace(4)], await TracesAsync(all));
        Assert.Equal([Trace(2)], await TracesAsync(all with { Services = ["orders"] }));
        Assert.Equal([Trace(3)], await TracesAsync(all with { Environments = ["staging"] }));
        Assert.Equal([Trace(1)], await TracesAsync(all with { FailedOnly = true }));
        Assert.Equal(
            [Trace(1), Trace(4)],
            await TracesAsync(all with { MinDuration = TimeSpan.FromMilliseconds(400) }));
        Assert.Equal([Trace(3)], await TracesAsync(all with { MaxDuration = TimeSpan.FromMilliseconds(50) }));
        Assert.Equal([Trace(1), Trace(2)], await TracesAsync(all with { Name = "CHECKOUT" }));
        Assert.Equal([Trace(1), Trace(2)], await TracesAsync(all with { Words = ["post", "CHECKOUT"] }));
        Assert.Empty(await TracesAsync(all with { Words = ["post", "health"] }));
        Assert.Equal([Trace(3)], await TracesAsync(all with { Hosts = ["web-1"] }));
        Assert.Equal([Trace(4)], await TracesAsync(all with { TraceId = Trace(4) }));
        Assert.Equal(
            [Trace(4)],
            await TracesAsync(all with
            {
                Attributes = new Dictionary<string, string> { ["http.route"] = "/payments" },
            }));
    }

    [Fact]
    public async Task ListAsync_TraceWithChildren_CountsSpansFailuresServicesAndFindsTheCause()
    {
        await using var database = await CreateAsync();
        var store = TestStores.Spans(database);
        var at = _day.AddHours(10);
        await store.WriteAsync(
            [
                Span(Trace(1), Id(1), null, "POST /api/checkout", at, 1840, SpanStatus.Error) with
                {
                    ServiceName = "checkout-web",
                    StatusMessage = "502",
                },
                Span(Trace(1), Id(2), Id(1), "POST /payments", at.AddMilliseconds(50), 1780, SpanStatus.Error),
                Span(Trace(1), Id(3), Id(2), "POST /authorize", at.AddMilliseconds(100), 1600, SpanStatus.Error) with
                {
                    ServiceName = "psp-client",
                    Events = [new SpanEvent(at.AddSeconds(1.7), "exception", Exception("The PSP did not answer"))],
                },
                Span(Trace(1), Id(4), Id(2), "SELECT payments", at.AddMilliseconds(60), 14),
            ],
            default);

        var trace = Assert.Single((await store.ListAsync(new TraceQuery(_day, _day.AddDays(1)), default)).Items);

        Assert.Equal(("POST /api/checkout", "checkout-web", true), (trace.Name, trace.ServiceName, trace.Failed));
        Assert.Equal((4, 3), (trace.Spans, trace.FailedSpans));
        Assert.Equal(
            new TraceFailure("psp-client", "POST /authorize", "The PSP did not answer", "POST /authorize"),
            trace.Cause);
        Assert.Equal(
            [
                new TraceServiceShare("payments", 2),
                new TraceServiceShare("checkout-web", 1),
                new TraceServiceShare("psp-client", 1),
            ],
            trace.Services);
    }

    [Fact]
    public async Task ListAsync_DeepestFailureHasNoException_TakesTheCauseFromTheSpanWithTheException()
    {
        await using var database = await CreateAsync();
        var store = TestStores.Spans(database);
        var at = _day.AddHours(11);
        await store.WriteAsync(
            [
                Span(Trace(1), Id(1), null, "POST /payments", at, 1800, SpanStatus.Error),
                Span(Trace(1), Id(2), Id(1), "POST /authorize", at.AddMilliseconds(10), 1600, SpanStatus.Error) with
                {
                    ServiceName = "psp-client",
                    Events = [new SpanEvent(at.AddSeconds(1.6), "exception", Exception("The PSP did not answer"))],
                },
                Span(Trace(1), Id(3), Id(2), "HTTPS POST psp", at.AddMilliseconds(20), 1500, SpanStatus.Error) with
                {
                    ServiceName = "psp-client",
                    StatusMessage = "timeout",
                },
            ],
            default);

        var trace = Assert.Single((await store.ListAsync(new TraceQuery(_day, _day.AddDays(1)), default)).Items);

        // The bare "timeout" below it says less than the exception that explains it.
        Assert.Equal(
            new TraceFailure("psp-client", "POST /authorize", "The PSP did not answer", "POST /authorize"),
            trace.Cause);
    }

    [Fact]
    public async Task DurationsAsync_BusyWindow_KeepsEveryFailedAndSlowTraceAndAnEvenSample()
    {
        await using var database = await CreateAsync();
        var store = TestStores.Spans(database);
        var roots = Enumerable.Range(1, 400).Select(i => Span(
                Trace(i),
                Id(i),
                null,
                "GET /",
                _day.AddHours(8).AddSeconds(i),
                i % 15 == 0 ? 2000 : 100 + (i % 10),
                i % 97 == 0 ? SpanStatus.Error : SpanStatus.Unset))
            .ToList();
        await store.WriteAsync(roots, default);

        var durations = await store.DurationsAsync(new TraceQuery(_day, _day.AddDays(1)), maxPoints: 60, default);

        Assert.Equal(400, durations.Read);
        Assert.True(durations.Points.Count <= 60);
        Assert.Equal(4, durations.Points.Count(point => point.Failed));
        Assert.Equal(26, durations.Points.Count(point => point.Duration >= TimeSpan.FromMilliseconds(2000)));
        Assert.Equal(TimeSpan.FromMilliseconds(2000), durations.P95);
    }

    [Fact]
    public async Task DurationsAsync_WindowBusierThanTheRead_SpreadsTheReadOverTheWholeWindow()
    {
        await using var database = await CreateAsync();
        var store = new SpanStore(database, TestStores.Options) { DurationsRead = 40 };
        // A quiet morning, then a busy evening with more traces than the read holds: the newest alone are all evening.
        var morning = Enumerable.Range(1, 20).Select(i => _day.AddHours(6).AddMinutes(i));
        var evening = Enumerable.Range(1, 200).Select(i => _day.AddHours(20).AddSeconds(i * 10));
        var roots = morning.Concat(evening)
            .Select((start, i) => Span(Trace(i + 1), Id(i + 1), null, "GET /", start, 100))
            .ToList();
        await store.WriteAsync(roots, default);

        var durations = await store.DurationsAsync(new TraceQuery(_day, _day.AddDays(1)), maxPoints: 100, default);

        Assert.InRange(durations.Read, 1, 40);
        Assert.Contains(durations.Points, point => point.Start < _day.AddHours(12));
        Assert.Contains(durations.Points, point => point.Start > _day.AddHours(20));
    }

    [Fact]
    public async Task DurationsAsync_WindowQuieterThanTheRead_ReadsEveryTrace()
    {
        await using var database = await CreateAsync();
        var store = new SpanStore(database, TestStores.Options) { DurationsRead = 40 };
        // Every trace in one minute: a quiet window is read whole, however its traces bunch up.
        var roots = Enumerable.Range(1, 30)
            .Select(i => Span(Trace(i), Id(i), null, "GET /", _day.AddHours(9).AddSeconds(i), 100))
            .ToList();
        await store.WriteAsync(roots, default);

        var durations = await store.DurationsAsync(new TraceQuery(_day, _day.AddDays(1)), maxPoints: 100, default);

        Assert.Equal(30, durations.Read);
        Assert.Equal(30, durations.Points.Count);
    }

    [Fact]
    public async Task DurationsAsync_MoreFailedAndSlowThanPoints_CountsEveryOneRead()
    {
        await using var database = await CreateAsync();
        var store = TestStores.Spans(database);
        var roots = Enumerable.Range(1, 400).Select(i => Span(
                Trace(i),
                Id(i),
                null,
                "GET /",
                _day.AddHours(8).AddSeconds(i),
                i % 15 == 0 ? 2000 : 100 + (i % 10),
                i % 97 == 0 ? SpanStatus.Error : SpanStatus.Unset))
            .ToList();
        await store.WriteAsync(roots, default);

        var durations = await store.DurationsAsync(new TraceQuery(_day, _day.AddDays(1)), maxPoints: 10, default);

        Assert.Equal(10, durations.Points.Count);
        Assert.Equal((4, 26), (durations.Failed, durations.Slow));
    }

    [Fact]
    public async Task ListAsync_WorstOrder_PagesFailedThenSlowestByKeyset()
    {
        await using var database = await CreateAsync();
        var store = TestStores.Spans(database);
        // Durations repeat, so the trace ID decides between equally slow traces, also across a page break.
        var roots = Enumerable.Range(1, 11)
            .Select(i => Span(
                Trace(i),
                Id(i),
                null,
                $"GET /{i}",
                _day.AddHours(8).AddMinutes(i),
                (i % 4) * 100,
                i % 3 == 0 ? SpanStatus.Error : SpanStatus.Ok))
            .ToList();
        await store.WriteAsync(roots, default);
        var query = new TraceQuery(_day, _day.AddDays(1), Limit: 3, Sort: TraceSort.Worst);

        var seen = new List<string>();
        TraceListCursor? cursor = null;

        do
        {
            var page = await store.ListAsync(query with { After = cursor }, default);
            seen.AddRange(page.Items.Select(item => item.TraceId));
            cursor = page.Next;
        }
        while (cursor is not null);

        var expected = roots
            .OrderByDescending(root => root.Status == SpanStatus.Error)
            .ThenByDescending(root => root.Duration)
            .ThenByDescending(root => root.TraceId, StringComparer.Ordinal)
            .Select(root => root.TraceId);
        Assert.Equal(expected, seen);
    }

    [Fact]
    public async Task ServicesAsync_TwoServices_CountsFailuresAndThe95thPercentileOfEach()
    {
        await using var database = await CreateAsync();
        var store = TestStores.Spans(database);
        var roots = Enumerable.Range(1, 20)
            .Select(i => Span(Trace(i), Id(i), null, "GET /", _day.AddHours(8).AddSeconds(i), i * 10))
            .Concat(
            [
                Span(Trace(21), Id(21), null, "POST /", _day.AddHours(8), 900, SpanStatus.Error) with
                {
                    ServiceName = "orders",
                },
                Span(Trace(22), Id(22), null, "POST /", _day.AddHours(9), 100) with { ServiceName = "orders" },
            ])
            .ToList();
        await store.WriteAsync(roots, default);

        var services = await store.ServicesAsync(new TraceQuery(_day, _day.AddDays(1)), default);

        Assert.Equal(
            [
                new TraceServiceCount("payments", 20, 0, TimeSpan.FromMilliseconds(190)),
                new TraceServiceCount("orders", 2, 1, TimeSpan.FromMilliseconds(900)),
            ],
            services);
    }

    [Fact]
    public async Task FiguresAsync_Window_CountsTracesFailuresSlowServicesAndThePeriodBefore()
    {
        await using var database = await CreateAsync();
        var store = TestStores.Spans(database);
        var start = _day.AddHours(8);
        var roots = Enumerable.Range(1, 20)
            .Select(i => Span(
                Trace(i),
                Id(i),
                null,
                "GET /",
                start.AddMinutes(i),
                i * 10,
                i % 5 == 0 ? SpanStatus.Error : SpanStatus.Unset))
            .Append(Span(Trace(21), Id(21), null, "GET /", start.AddMinutes(30), 50) with { ServiceName = "orders" })
            .Append(Span(Trace(22), Id(22), Id(21), "SELECT", start.AddMinutes(30), 5))
            .Append(Span(Trace(23), Id(23), null, "GET /", start.AddMinutes(-10), 50))
            .Append(Span(Trace(24), Id(24), null, "GET /", start.AddMinutes(-50), 50))
            .Append(Span(Trace(25), Id(25), null, "GET /", start.AddMinutes(-70), 50))
            .ToList();
        await store.WriteAsync(roots, default);

        var figures = await store.FiguresAsync(new TraceQuery(start, start.AddHours(1)), default);

        // 21 roots, nearest rank: the 11th and the 20th durations of 10 to 200 ms with one 50 ms among them.
        Assert.Equal(
            new TraceFigures(
                21,
                4,
                2,
                TimeSpan.FromMilliseconds(100),
                TimeSpan.FromMilliseconds(190),
                2,
                2),
            figures);
    }

    [Fact]
    public async Task ListAsync_ChildSpanAttribute_FindsItsTraceAndTheCountAgrees()
    {
        await using var database = await CreateAsync();
        var store = TestStores.Spans(database);
        var start = _day.AddHours(8);
        var statement = new Dictionary<string, string> { ["db.query.summary"] = "SELECT orders" };
        await store.WriteAsync(
            [
                Span(Trace(1), Id(1), null, "GET /orders", start, 100),
                Span(Trace(1), Id(2), Id(1), "SELECT", start, 10) with { Attributes = statement },
                Span(Trace(2), Id(3), null, "GET /orders", start.AddMinutes(1), 100),
                Span(Trace(2), Id(4), Id(3), "SELECT", start.AddMinutes(1), 10),
                Span(Trace(3), Id(5), null, "GET /stock", start.AddMinutes(2), 100) with { Attributes = statement },
            ],
            default);
        var query = new TraceQuery(
            start,
            start.AddHours(1),
            SpanAttributes: [new("db.query.summary", "SELECT orders")]);

        var page = await store.ListAsync(query, default);
        var count = await store.CountAsync(query, default);

        // Any span of the trace may carry the term, its root included; the list and the count read the same traces.
        Assert.Equal([Trace(3), Trace(1)], page.Items.Select(item => item.TraceId));
        Assert.Equal(new TraceCount(2, null), count);
    }

    [Fact]
    public async Task CountAsync_Window_CountsItsTracesAlone()
    {
        await using var database = await CreateAsync();
        var store = TestStores.Spans(database);
        var start = _day.AddHours(8);
        var roots = Enumerable.Range(1, 5)
            .Select(i => Span(Trace(i), Id(i), null, "GET /", start.AddMinutes(i), 10))
            .Append(Span(Trace(6), Id(6), Id(1), "SELECT", start.AddMinutes(1), 5))
            .Append(Span(Trace(7), Id(7), null, "GET /", start.AddMinutes(-10), 50))
            .ToList();
        await store.WriteAsync(roots, default);

        var count = await store.CountAsync(new TraceQuery(start, start.AddHours(1)), default);

        Assert.Equal(new TraceCount(5, null), count);
    }

    [Fact]
    public async Task FiguresAsync_EmptyWindow_HasNoPercentiles()
    {
        await using var database = await CreateAsync();
        var store = TestStores.Spans(database);

        var figures = await store.FiguresAsync(
            new TraceQuery(_day, _day.AddHours(1), FailedOnly: true),
            default);

        Assert.Equal(new TraceFigures(0, 0, 0, null, null, 0, 0), figures);
    }

    [Fact]
    public async Task RouteCallsAsync_Requests_GroupTheirStatementsAndHostsByRoute()
    {
        await using var database = await CreateAsync();
        var store = TestStores.Spans(database);
        var spans = new List<Span>();

        // Three GET /orders, each loading twelve customers one by one and calling the PSP once; one GET /health.
        for (var request = 1; request <= 3; request++)
        {
            var start = _day.AddHours(8).AddMinutes(request);
            spans.Add(Root(request, start, "/orders"));
            var customers = ("db.query.summary", "SELECT customers");
            var psp = ("server.address", "psp.example.com");
            spans.AddRange(Enumerable.Range(0, 12).Select(call =>
                Call(request, (request * 100) + call, start.AddMilliseconds(call), 2, customers)));
            spans.Add(Call(request, (request * 100) + 50, start.AddMilliseconds(40), 10, psp));
        }

        spans.Add(Root(9, _day.AddHours(9), "/health"));
        spans.Add(Call(9, 901, _day.AddHours(9), 1, ("db.statement", "SELECT 1")));

        // Another service's request is not this one's.
        spans.Add(Root(10, _day.AddHours(9), "/orders") with { ServiceName = "orders" });

        // checkout calls payments' POST /pay: a request of payments too, though no trace starts with it. checkout's own
        // statement stays checkout's.
        var called = _day.AddHours(10);
        spans.Add(Root(11, called, "/checkout") with { ServiceName = "checkout" });
        spans.Add(Call(11, 1102, called.AddMilliseconds(1), 1, ("db.statement", "SELECT carts")) with
        {
            ServiceName = "checkout",
        });
        spans.Add(Root(11, called.AddMilliseconds(5), "/pay") with
        {
            SpanId = Id(1100),
            ParentSpanId = Id(11),
        });
        spans.Add(Call(11, 1101, called.AddMilliseconds(6), 1, ("db.statement", "SELECT pay")) with
        {
            ParentSpanId = Id(1100),
        });
        await store.WriteAsync(spans, default);

        var calls = await store.RouteCallsAsync(
            new TraceQuery(_day, _day.AddDays(1), Services: ["payments"]),
            1_000,
            default);

        Assert.Equal(5, calls.Requests);
        Assert.Equal(
            [
                new RouteCall("/orders", "GET", RouteCallKind.Database, "SELECT customers", 3, 3, 36, 12,
                    TimeSpan.FromMilliseconds(72), TimeSpan.FromMilliseconds(2), Summarized: true),
                new RouteCall("/orders", "GET", RouteCallKind.Http, "psp.example.com", 3, 3, 3, 1,
                    TimeSpan.FromMilliseconds(30), TimeSpan.FromMilliseconds(10)),
                new RouteCall("/health", "GET", RouteCallKind.Database, "SELECT 1", 1, 1, 1, 1,
                    TimeSpan.FromMilliseconds(1), TimeSpan.FromMilliseconds(1)),
                new RouteCall("/pay", "GET", RouteCallKind.Database, "SELECT pay", 1, 1, 1, 1,
                    TimeSpan.FromMilliseconds(1), TimeSpan.FromMilliseconds(1)),
            ],
            calls.Calls);
    }

    [Fact]
    public async Task ListAsync_CauseNamedAfterItsStatement_HasAPlainNameWithoutTheStatement()
    {
        await using var database = await CreateAsync();
        var store = TestStores.Spans(database);
        var at = _day.AddHours(8);
        await store.WriteAsync(
            [
                Span(Trace(1), Id(1), null, "GET /orders", at, 100) with { Status = SpanStatus.Error },
                Span(Trace(1), Id(2), Id(1), "SELECT Secret FROM Orders", at.AddMilliseconds(5), 20) with
                {
                    Status = SpanStatus.Error,
                    Attributes = new Dictionary<string, string>
                    {
                        ["db.system.name"] = "mssql",
                        ["db.query.text"] = "SELECT Secret FROM Orders",
                    },
                },
            ],
            default);

        var trace = Assert.Single((await store.ListAsync(new TraceQuery(_day, _day.AddDays(1)), default)).Items);

        Assert.Equal(("SELECT Secret FROM Orders", "mssql query"), (trace.Cause!.SpanName, trace.Cause.PlainName));
    }

    [Fact]
    public async Task ClickTracesAsync_BrowserRoots_ReadsTheNewestWithAllTheirSpans()
    {
        await using var database = await CreateAsync();
        var store = TestStores.Spans(database);
        var start = _day.AddHours(8);
        var webjs = new Dictionary<string, string>
        {
            ["service.name"] = "shop-web",
            ["telemetry.sdk.language"] = "webjs",
        };
        var spans = new List<Span>();

        // Three clicks of shop-web, each with the API's span below it, its clock a few seconds behind.
        for (var click = 1; click <= 3; click++)
        {
            spans.Add(Span(Trace(click), Id(click), null, "Save order", start.AddMinutes(click), 900) with
            {
                Kind = SpanKind.Internal,
                ServiceName = "shop-web",
                ResourceAttributes = webjs,
            });
            spans.Add(Span(
                Trace(click),
                Id(click * 100),
                Id(click),
                "POST /orders",
                start.AddMinutes(click).AddSeconds(-5),
                300));
        }

        // A server's own trace of shop-web's name and a click outside the window are not read.
        spans.Add(Span(Trace(4), Id(4), null, "GET /", start.AddMinutes(2), 10) with { ServiceName = "shop-web" });
        spans.Add(Span(Trace(5), Id(5), null, "Save order", start.AddHours(-2), 900) with
        {
            ServiceName = "shop-web",
            ResourceAttributes = webjs,
        });
        await store.WriteAsync(spans, default);

        var read = await store.ClickTracesAsync(
            new TraceQuery(start, start.AddHours(1), ["shop-web"]),
            maxTraces: 2,
            default);

        Assert.Equal(
            [(Trace(2), Id(2)), (Trace(2), Id(200)), (Trace(3), Id(3)), (Trace(3), Id(300))],
            read.Select(span => (span.TraceId, span.SpanId)).Order());
    }

    private static Span Root(int trace, DateTimeOffset start, string route) =>
        Span(Trace(trace), Id(trace), null, $"GET {route}", start, 100) with
        {
            Attributes = new Dictionary<string, string> { ["http.route"] = route, ["http.request.method"] = "GET" },
        };

    private static Span Call(
        int trace,
        int id,
        DateTimeOffset start,
        int milliseconds,
        (string Key, string Value) attribute) =>
        Span(Trace(trace), Id(id), Id(trace), "call", start, milliseconds) with
        {
            Attributes = new Dictionary<string, string> { [attribute.Key] = attribute.Value },
        };

    internal static string Trace(int number) =>
        number.ToString("x32", System.Globalization.CultureInfo.InvariantCulture);

    internal static string Id(int number) => number.ToString("x16", System.Globalization.CultureInfo.InvariantCulture);

    internal static Span Span(
        string traceId,
        string spanId,
        string? parentId,
        string name,
        DateTimeOffset start,
        int milliseconds,
        SpanStatus status = SpanStatus.Unset) => new(
        traceId,
        spanId,
        parentId,
        name,
        parentId is null ? SpanKind.Server : SpanKind.Client,
        start,
        TimeSpan.FromMilliseconds(milliseconds),
        status,
        null,
        "payments",
        "production",
        null,
        new Dictionary<string, string>(),
        new Dictionary<string, string> { ["service.name"] = "payments" },
        [],
        [],
        SpanDropped.None);

    private static Dictionary<string, string> Exception(string message) => new()
    {
        ["exception.type"] = "System.TimeoutException",
        ["exception.message"] = message,
    };

    private static void AssertSame(Span expected, Span actual)
    {
        Assert.Equal(
            expected with { Attributes = null!, ResourceAttributes = null!, Events = null!, Links = null! },
            actual with { Attributes = null!, ResourceAttributes = null!, Events = null!, Links = null! });
        Assert.Equal(expected.Attributes, actual.Attributes);
        Assert.Equal(expected.ResourceAttributes, actual.ResourceAttributes);
        Assert.Equal(
            expected.Events.Select(@event => (@event.Timestamp, @event.Name)),
            actual.Events.Select(@event => (@event.Timestamp, @event.Name)));
        Assert.Equal(expected.Events.Select(e => e.Attributes.Count), actual.Events.Select(e => e.Attributes.Count));
        Assert.Equal(
            expected.Links.Select(link => (link.TraceId, link.SpanId)),
            actual.Links.Select(link => (link.TraceId, link.SpanId)));
    }

    private async Task<NpgsqlDataSource> CreateAsync()
    {
        var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        await new SpanPartitions(database, TimeProvider.System, NullLogger<SpanPartitions>.Instance)
            .EnsureAsync(_day, default);

        return database;
    }
}
