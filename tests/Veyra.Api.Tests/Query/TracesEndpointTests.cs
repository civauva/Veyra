using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Veyra.Core.Traces;
using Veyra.Testing;

namespace Veyra.Api.Tests.Query;

/// <summary>
/// Traces end to end (ADR 0014): spans sent over OTLP, then listed, charted, and opened through the API.
/// </summary>
[Collection(PostgresGroup.Name)]
public class TracesEndpointTests(PostgresFixture postgres)
{
    private const string _traceId = "5b8efff798038103d269b633813fc60c";

    [Fact]
    public async Task GetTraces_Anonymous_ReturnsUnauthorized()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var anonymous = factory.CreateHttpsClient();

        using var response = await anonymous.GetAsync(new Uri("/api/v1/traces", UriKind.Relative));

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task PostTracesThenGet_JsonWithHexIds_ListsTheTraceAndOpensItWithEverySpan()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var key = await CreateKeyAsync(admin);
        using var sender = factory.CreateClient();
        sender.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", key);
        var start = DateTimeOffset.UtcNow.AddMinutes(-5);

        using var post = await sender.PostAsync(
            new Uri("/v1/traces", UriKind.Relative),
            new StringContent(CheckoutJson(start), Encoding.UTF8, "application/json"));
        Assert.Equal(HttpStatusCode.OK, post.StatusCode);
        var list = await WaitForTracesAsync(admin, "/api/v1/traces");

        var item = Assert.Single(list.Items);
        Assert.Equal((_traceId, "POST /api/checkout", "checkout-web"), (item.TraceId, item.Name, item.Service));
        Assert.Equal((true, 3, 2), (item.Failed, item.Spans, item.FailedSpans));
        Assert.Equal(1840, item.DurationMs, 3);
        Assert.Equal(("psp-client", "The PSP did not answer"), (item.Cause!.Service, item.Cause.Message));
        // Each service sent one span; equal counts are listed by name.
        Assert.Equal(["checkout-web", "postgres", "psp-client"], item.Services.Select(share => share.Service));

        var trace = await admin.GetFromJsonAsync<TraceDto>(
            $"/api/v1/traces/{_traceId}?at={Uri.EscapeDataString(start.ToString("O"))}");

        Assert.Equal(3, trace!.Spans.Count);
        var root = trace.Spans[0];
        Assert.Equal(("Server", "Error", (string?)null), (root.Kind, root.Status, root.ParentSpanId));
        var psp = trace.Spans.Single(span => span.Service == "psp-client");
        Assert.Equal(root.SpanId, psp.ParentSpanId);
        Assert.Equal("exception", Assert.Single(psp.Events).Name);
        Assert.Equal("System.TimeoutException", psp.Events[0].Attributes["exception.type"]);

        var errors = await admin.GetFromJsonAsync<TraceDto>(
            $"/api/v1/traces/{_traceId}?errorsOnly=true&at={Uri.EscapeDataString(start.ToString("O"))}");

        Assert.Equal(2, errors!.Spans.Count);
        Assert.All(errors.Spans, span => Assert.Equal("Error", span.Status));
        Assert.Equal((3, 2), (errors.Summary.Spans, errors.Summary.Failed));
        Assert.Equal(1840, errors.Summary.DurationMs, 3);
    }

    [Fact]
    public async Task GetRoutes_ServiceWithoutTraces_AnswersNoRoutes_AndNeedsExactlyOneService()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        var empty = await admin.GetFromJsonAsync<JsonElement>("/api/v1/traces/routes?service=checkout-web");
        using var none = await admin.GetAsync(new Uri("/api/v1/traces/routes", UriKind.Relative));
        using var two = await admin.GetAsync(new Uri("/api/v1/traces/routes?service=a&service=b", UriKind.Relative));

        // What a service's requests called, route by route (VEY-99).
        Assert.Equal(0, empty.GetProperty("requests").GetInt32());
        Assert.Equal(2_000, empty.GetProperty("maxRequests").GetInt32());
        Assert.Empty(empty.GetProperty("routes").EnumerateArray());
        Assert.Equal((HttpStatusCode.BadRequest, HttpStatusCode.BadRequest), (none.StatusCode, two.StatusCode));
    }

    [Fact]
    public async Task GetActions_AppWithoutClicks_AnswersNoActions_AndNeedsExactlyOneService()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        var empty = await admin.GetFromJsonAsync<JsonElement>("/api/v1/traces/actions?service=shop-web");
        using var none = await admin.GetAsync(new Uri("/api/v1/traces/actions", UriKind.Relative));
        using var query = await admin.GetAsync(
            new Uri($"/api/v1/traces/actions?service=shop-web&q={Uri.EscapeDataString("host:web-1")}", UriKind.Relative));

        // A browser app's actions with where their time went (ADR 0086).
        Assert.Equal(0, empty.GetProperty("traces").GetInt32());
        Assert.Equal(200, empty.GetProperty("maxTraces").GetInt32());
        Assert.Empty(empty.GetProperty("actions").EnumerateArray());
        Assert.Equal((HttpStatusCode.BadRequest, HttpStatusCode.BadRequest), (none.StatusCode, query.StatusCode));
    }

    [Fact]
    public async Task GetTraces_SmallLimit_PagesWithACursor()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow;
        await WriteAsync(factory, Root(1, now.AddMinutes(-2), 100), Root(2, now.AddMinutes(-1), 100));

        var first = await admin.GetFromJsonAsync<TraceListDto>("/api/v1/traces?limit=1");
        var second = await admin.GetFromJsonAsync<TraceListDto>($"/api/v1/traces?limit=1&cursor={first!.NextCursor}");

        Assert.Equal("GET /2", Assert.Single(first.Items).Name);
        Assert.Equal("GET /1", Assert.Single(second!.Items).Name);
        Assert.Null(second.NextCursor);
    }

    [Fact]
    public async Task GetDurations_AndTheSlowFilter_UseThe95thPercentile()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow;
        await WriteAsync(
            factory,
            [.. Enumerable.Range(1, 37).Select(i => Root(i, now.AddMinutes(-40).AddSeconds(i), 100)),
             Root(38, now.AddMinutes(-4), 2500),
             Root(39, now.AddMinutes(-3), 2800),
             Root(40, now.AddMinutes(-2), 3000)]);

        var durations = await admin.GetFromJsonAsync<DurationsDto>("/api/v1/traces/durations");
        var slow = await admin.GetFromJsonAsync<TraceListDto>("/api/v1/traces?slow=true");

        Assert.Equal((40, 2500d), (durations!.Read, durations.P95Ms!.Value));
        Assert.Equal(40, durations.Points.Count);
        // The 38th of 40 durations is the 95th percentile, so the three slowest are slow.
        Assert.Equal(["GET /40", "GET /39", "GET /38"], slow!.Items.Select(item => item.Name));
    }

    [Fact]
    public async Task GetServices_ListsTheServicesOfTheWindowWithTheirTraces()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow;
        await WriteAsync(
            factory,
            Root(1, now.AddMinutes(-3), 10),
            Root(2, now.AddMinutes(-2), 10),
            Root(3, now.AddMinutes(-1), 10) with { ServiceName = "orders" });

        var services = await admin.GetFromJsonAsync<List<ServiceDto>>("/api/v1/traces/services");

        Assert.Equal([new ServiceDto("payments", 2, 10, 0), new ServiceDto("orders", 1, 10, 0)], services);
    }

    [Fact]
    public async Task GetServices_Slowest_OrdersByThe95thPercentileWithFailures()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow;
        await WriteAsync(
            factory,
            Root(1, now.AddMinutes(-3), 10),
            Root(2, now.AddMinutes(-2), 30),
            Root(3, now.AddMinutes(-1), 400) with { ServiceName = "orders", Status = SpanStatus.Error });

        var services = await admin.GetFromJsonAsync<List<ServiceDto>>("/api/v1/traces/services?order=slowest");

        Assert.Equal([new ServiceDto("orders", 1, 400, 1), new ServiceDto("payments", 2, 30, 0)], services);
    }

    [Fact]
    public async Task GetTraces_Worst_ListsFailedThenSlowestAndPagesWithACursor()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow;
        await WriteAsync(
            factory,
            Root(1, now.AddMinutes(-4), 900),
            Root(2, now.AddMinutes(-3), 50) with { Status = SpanStatus.Error },
            Root(3, now.AddMinutes(-2), 300),
            Root(4, now.AddMinutes(-1), 20));

        var first = await admin.GetFromJsonAsync<TraceListDto>("/api/v1/traces?order=worst&limit=2");
        var second = await admin.GetFromJsonAsync<TraceListDto>(
            $"/api/v1/traces?order=worst&limit=2&cursor={first!.NextCursor}");
        using var mixed = await admin.GetAsync(
            new Uri($"/api/v1/traces?limit=2&cursor={first.NextCursor}", UriKind.Relative));

        Assert.Equal(["GET /2", "GET /1"], first.Items.Select(item => item.Name));
        Assert.Equal(["GET /3", "GET /4"], second!.Items.Select(item => item.Name));
        Assert.Null(second.NextCursor);
        // A cursor of one order does not continue the other.
        Assert.Equal(HttpStatusCode.BadRequest, mixed.StatusCode);
    }

    [Fact]
    public async Task GetTraces_HeaderOrders_SortEachColumnBothWaysWithTheirOwnCursors()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow;
        await WriteAsync(
            factory,
            Root(1, now.AddMinutes(-4), 900),
            Root(2, now.AddMinutes(-3), 50) with { Status = SpanStatus.Error },
            Root(3, now.AddMinutes(-2), 300),
            Root(4, now.AddMinutes(-1), 20),
            Child(3, 31, now.AddMinutes(-2)),
            Child(3, 32, now.AddMinutes(-2)),
            Child(1, 11, now.AddMinutes(-4)));

        async Task<string[]> NamesAsync(string order) =>
            [.. (await admin.GetFromJsonAsync<TraceListDto>($"/api/v1/traces?order={order}"))!.Items
                .Select(item => item.Name)];

        Assert.Equal(["GET /4", "GET /2", "GET /3", "GET /1"], await NamesAsync("duration"));
        Assert.Equal(["GET /1", "GET /3", "GET /2", "GET /4"], await NamesAsync("-duration"));
        Assert.Equal(["GET /1", "GET /2", "GET /3", "GET /4"], await NamesAsync("start"));
        Assert.Equal(["GET /4", "GET /3", "GET /2", "GET /1"], await NamesAsync("newest"));
        Assert.Equal(["GET /4", "GET /3", "GET /1", "GET /2"], await NamesAsync("status"));
        Assert.Equal(["GET /4", "GET /3", "GET /2", "GET /1"], await NamesAsync("-name"));
        Assert.Equal(["GET /3", "GET /1", "GET /2", "GET /4"], await NamesAsync("-spans"));

        var first = await admin.GetFromJsonAsync<TraceListDto>("/api/v1/traces?order=-duration&limit=2");
        var second = await admin.GetFromJsonAsync<TraceListDto>(
            $"/api/v1/traces?order=-duration&limit=2&cursor={first!.NextCursor}");
        using var reversed = await admin.GetAsync(
            new Uri($"/api/v1/traces?order=duration&limit=2&cursor={first.NextCursor}", UriKind.Relative));

        Assert.Equal(["GET /2", "GET /4"], second!.Items.Select(item => item.Name));
        // A cursor of one direction does not continue the other.
        Assert.Equal(HttpStatusCode.BadRequest, reversed.StatusCode);
    }

    [Fact]
    public async Task GetTraces_SpanCountAndOk_KeepOnlyTheTracesWithin()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow;
        await WriteAsync(
            factory,
            [.. Enumerable.Range(1, 19).Select(i => Root(i, now.AddMinutes(-30).AddSeconds(i), i * 10)),
             Root(20, now.AddMinutes(-20), 1000) with { Status = SpanStatus.Error },
             Root(21, now.AddMinutes(-19), 5) with { Status = SpanStatus.Error },
             Child(5, 51, now.AddMinutes(-30)),
             Child(5, 52, now.AddMinutes(-30)),
             Child(7, 71, now.AddMinutes(-30))]);

        var counted = await admin.GetFromJsonAsync<TraceListDto>("/api/v1/traces?minSpans=2&maxSpans=3");
        var ok = await admin.GetFromJsonAsync<TraceListDto>("/api/v1/traces?ok=true&limit=100");
        var figures = await admin.GetFromJsonAsync<SummaryFiguresDto>("/api/v1/traces/summary?minSpans=3");

        Assert.Equal(["GET /7", "GET /5"], counted!.Items.Select(item => item.Name));
        Assert.Equal(18, ok!.Items.Count);
        Assert.DoesNotContain(ok.Items, item => item.Failed || item.DurationMs >= 190);
        Assert.Equal(1, figures!.Traces);
    }

    [Theory]
    [InlineData("/api/v1/traces?order=-worst")]
    [InlineData("/api/v1/traces?order=Duration")]
    [InlineData("/api/v1/traces?minSpans=-1")]
    [InlineData("/api/v1/traces?minSpans=5&maxSpans=2")]
    [InlineData("/api/v1/traces/summary?maxSpans=-3")]
    [InlineData("/api/v1/traces?ok=true&failed=true")]
    public async Task Get_InvalidOrderOrSpanCount_IsAProblem(string path)
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var response = await admin.GetAsync(new Uri(path, UriKind.Relative));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Theory]
    [InlineData("/api/v1/traces?order=sideways")]
    [InlineData("/api/v1/traces/services?order=sideways")]
    public async Task Get_UnknownOrder_IsAProblem(string path)
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var response = await admin.GetAsync(new Uri(path, UriKind.Relative));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
    }

    [Fact]
    public async Task GetSummary_FiltersAndPeriodBefore_CountsTheRangeOnTheServer()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var to = DateTimeOffset.UtcNow;
        var from = to.AddMinutes(-30);
        await WriteAsync(
            factory,
            [.. Enumerable.Range(1, 19).Select(i => Root(i, from.AddMinutes(1).AddSeconds(i), i * 10)),
             Root(20, from.AddMinutes(2), 1000) with { Status = SpanStatus.Error },
             Root(21, from.AddMinutes(3), 70) with { ServiceName = "orders" },
             Root(22, from.AddMinutes(-10), 70),
             Root(23, from.AddMinutes(-20), 70) with { Environment = "staging" }]);
        var range = $"from={Uri.EscapeDataString(from.ToString("O"))}&to={Uri.EscapeDataString(to.ToString("O"))}";

        var all = await admin.GetFromJsonAsync<SummaryFiguresDto>($"/api/v1/traces/summary?{range}");
        var production = await admin.GetFromJsonAsync<SummaryFiguresDto>(
            $"/api/v1/traces/summary?{range}&environment=production&service=payments");

        Assert.Equal(new SummaryFiguresDto(21, 1, 2, 100, 190, 2, 2), all);
        Assert.Equal(new SummaryFiguresDto(20, 1, 2, 100, 190, 1, 1), production);
    }

    [Fact]
    public async Task GetTraces_ExploreQuery_FiltersByTheTermsLogsAndTracesShare()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow;
        await WriteAsync(
            factory,
            Root(1, now.AddMinutes(-4), 100) with
            {
                Name = "POST /orders",
                Attributes = new Dictionary<string, string> { ["customer.id"] = "88412" },
            },
            Root(2, now.AddMinutes(-3), 100) with { Name = "POST /orders", HostName = "web-1" },
            Root(3, now.AddMinutes(-2), 100) with
            {
                Attributes = new Dictionary<string, string> { ["customer.id"] = "88412" },
            });

        async Task<string[]> NamesAsync(string q) =>
            [.. (await admin.GetFromJsonAsync<TraceListDto>($"/api/v1/traces?q={Uri.EscapeDataString(q)}"))!
                .Items.Select(item => item.TraceId)];

        // Explore's query (ADR 0058): an attribute, words of the name, a host, and a trace, ANDed with each other.
        Assert.Equal([Id(3), Id(1)], await NamesAsync("customer.id:88412"));
        Assert.Equal([Id(1)], await NamesAsync("customer.id:88412 \"POST /orders\""));
        Assert.Equal([Id(2)], await NamesAsync("host:web-1"));
        Assert.Equal([Id(2)], await NamesAsync($"trace:{Id(2).ToUpperInvariant()}"));
        Assert.Empty(await NamesAsync("service:orders service:payments trace:" + Id(1) + " trace:" + Id(2)));

        var count = await admin.GetFromJsonAsync<JsonElement>(
            $"/api/v1/traces/count?q={Uri.EscapeDataString("customer.id:88412")}");

        Assert.Equal(2, count.GetProperty("count").GetInt64());
        Assert.False(count.GetProperty("more").GetBoolean());
    }

    [Fact]
    public async Task GetTraces_ChildSpanAttribute_FindsItsTraceAndTheRootTermsStillMeanTheRequest()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow;
        var route = new Dictionary<string, string> { ["http.route"] = "/orders/{id}" };
        await WriteAsync(
            factory,
            Root(1, now.AddMinutes(-4), 100) with { Attributes = route },
            Child(1, 11, now.AddMinutes(-4)) with
            {
                Attributes = new Dictionary<string, string>
                {
                    ["db.query.summary"] = "SELECT orders",
                    ["server.address"] = "db-01",
                    ["http.route"] = "/stock",
                },
            },
            Root(2, now.AddMinutes(-3), 100) with { Attributes = route },
            Child(2, 12, now.AddMinutes(-3)) with
            {
                Attributes = new Dictionary<string, string> { ["db.query.summary"] = "SELECT stock" },
            },
            Root(3, now.AddMinutes(-2), 100) with { ServiceName = "orders" },
            Child(3, 13, now.AddMinutes(-2)) with
            {
                ServiceName = "orders",
                Attributes = new Dictionary<string, string> { ["db.query.summary"] = "SELECT orders" },
            });

        async Task<string[]> IdsAsync(string q) =>
            [.. (await admin.GetFromJsonAsync<TraceListDto>($"/api/v1/traces?q={Uri.EscapeDataString(q)}"))!
                .Items.Select(item => item.TraceId)];

        async Task<long> CountAsync(string q) =>
            (await admin.GetFromJsonAsync<JsonElement>($"/api/v1/traces/count?q={Uri.EscapeDataString(q)}"))
                .GetProperty("count")
                .GetInt64();

        // A route page's lead (ADR 0058): the statement and the host are on a child span; the service and the route
        // still mean the request, its root.
        const string lead =
            "service:payments http.route:/orders/{id} db.query.summary:\"SELECT orders\" server.address:db-01";
        Assert.Equal([Id(1)], await IdsAsync(lead));
        Assert.Equal(1, await CountAsync(lead));
        Assert.Equal([Id(3), Id(1)], await IdsAsync("db.query.summary:\"SELECT orders\""));
        Assert.Equal(2, await CountAsync("db.query.summary:\"SELECT orders\""));

        // A child's own route does not make its trace a request of that route.
        Assert.Empty(await IdsAsync("http.route:/stock"));
        Assert.Equal([Id(2), Id(1)], await IdsAsync("http.route:/orders/{id}"));
    }

    [Fact]
    public async Task GetTraces_ChildSpanAttributeOverManyTraces_IsReadQuickly()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow;
        var spans = new List<Span>();

        for (var trace = 1; trace <= 2_000; trace++)
        {
            var start = now.AddMinutes(-50).AddSeconds(trace);
            spans.Add(Root(trace, start, 100));
            spans.Add(Child(trace, 10_000 + trace, start) with
            {
                Attributes = new Dictionary<string, string>
                {
                    ["db.query.summary"] = trace % 100 == 0 ? "SELECT orders" : "SELECT stock",
                },
            });
        }

        await WriteAsync(factory, [.. spans]);
        var q = Uri.EscapeDataString("db.query.summary:\"SELECT orders\"");
        var times = new List<double>();

        foreach (var url in new[] { $"/api/v1/traces?q={q}", $"/api/v1/traces/count?q={q}" })
        {
            var watch = System.Diagnostics.Stopwatch.StartNew();
            using var response = await admin.GetAsync(new Uri(url, UriKind.Relative));
            response.EnsureSuccessStatusCode();
            times.Add(watch.Elapsed.TotalMilliseconds);
        }

        // Explore's budget for a tab's read (ADR 0014, ADR 0058).
        Assert.All(times, time => Assert.True(time < 2_000, $"A trace read took {time:F0} ms."));
        Assert.Equal(20, (await admin.GetFromJsonAsync<JsonElement>($"/api/v1/traces/count?q={q}"))
            .GetProperty("count")
            .GetInt64());
    }

    [Fact]
    public async Task GetTraces_CommonChildSpanAttributeOverTheLongestWindow_IsReadQuicklyAmongTheNewest()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow;
        const int traces = 24_000;

        // A month of traces, nine in ten with eight database calls that each carry the value: millions of spans would
        // carry it on a busy installation, so the read must never gather them all.
        for (var first = 1; first <= traces; first += 4_000)
        {
            var spans = new List<Span>();

            for (var trace = first; trace < first + 4_000; trace++)
            {
                var start = now.AddDays(-30).AddSeconds(trace * 100);
                spans.Add(Root(trace, start, 100));

                for (var call = 1; call <= 8; call++)
                {
                    spans.Add(Child(trace, (trace * 10) + call + 100_000_000, start) with
                    {
                        Attributes = new Dictionary<string, string>
                        {
                            ["db.system"] = trace % 10 == 0 ? "mssql" : "postgresql",
                        },
                    });
                }
            }

            await WriteAsync(factory, [.. spans]);
        }

        var range = $"from={Uri.EscapeDataString(now.AddDays(-31).ToString("O"))}"
            + $"&to={Uri.EscapeDataString(now.ToString("O"))}";
        var q = Uri.EscapeDataString("db.system:postgresql");
        var times = new List<double>();
        JsonElement list = default;
        JsonElement count = default;

        foreach (var path in new[] { "/api/v1/traces", "/api/v1/traces/count" })
        {
            var watch = System.Diagnostics.Stopwatch.StartNew();
            var body = await admin.GetFromJsonAsync<JsonElement>($"{path}?{range}&q={q}");
            times.Add(watch.Elapsed.TotalMilliseconds);

            if (path.EndsWith("count", StringComparison.Ordinal))
            {
                count = body;
            }
            else
            {
                list = body;
            }
        }

        // Explore's budget for a tab's read (ADR 0014, ADR 0058); the traces are looked for among the newest, and the
        // answer says so.
        Assert.All(times, time => Assert.True(time < 2_000, $"A trace read took {time:F0} ms."));
        Assert.Equal(TraceQuery.NewestRead, list.GetProperty("newestRead").GetInt32());
        Assert.Equal(50, list.GetProperty("items").GetArrayLength());
        Assert.Equal(TraceQuery.NewestRead * 9 / 10, count.GetProperty("count").GetInt64());
        Assert.True(count.GetProperty("more").GetBoolean());
        Assert.Equal(TraceQuery.NewestRead, count.GetProperty("bound").GetInt32());
    }

    [Theory]
    [InlineData("/api/v1/traces", "level:error", "Traces have no level")]
    [InlineData("/api/v1/traces/summary", "span:00f067aa0ba902b7", "span:")]
    [InlineData("/api/v1/traces/count", "stack:PspClient.cs", "stack:")]
    [InlineData("/api/v1/traces/durations", "trace:abc", "32 hexadecimal")]
    public async Task GetTraces_TermTracesCannotUse_IsAProblemThatSaysWhy(string path, string q, string reason)
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var response = await admin.GetAsync(new Uri($"{path}?q={Uri.EscapeDataString(q)}", UriKind.Relative));
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains(reason, problem.GetProperty("title").GetString(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task GetRoutes_Query_IsAProblemThatSaysTheRoutesTakeNone()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var response = await admin.GetAsync(
            new Uri($"/api/v1/traces/routes?service=orders&q={Uri.EscapeDataString("host:web-1")}", UriKind.Relative));
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();

        // The routes read applies only the service and the environment; a query it would ignore is refused.
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("no query", problem.GetProperty("title").GetString(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task GetSummary_InvalidWindow_IsAProblem()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var response = await admin.GetAsync(new Uri(
            "/api/v1/traces/summary?from=2026-11-26T12:00:00Z&to=2026-11-26T11:00:00Z",
            UriKind.Relative));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task GetTrace_LoopOfQueries_FoldsThemIntoOneRow_AndPagesTheRunsSlowestFirst()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var start = DateTimeOffset.UtcNow.AddMinutes(-5);
        var root = Root(7, start, 900);
        var runs = Enumerable.Range(1, 30)
            .Select(index => root with
            {
                SpanId = (0x100 + index).ToString("x16", CultureInfo.InvariantCulture),
                ParentSpanId = root.SpanId,
                Name = "SELECT Deployment",
                Kind = SpanKind.Client,
                Start = start.AddMilliseconds(index * 10),
                Duration = TimeSpan.FromMilliseconds(index == 17 ? 40 : 5),
                Attributes = new Dictionary<string, string> { ["db.system.name"] = "mssql" },
            })
            .ToArray();
        await WriteAsync(factory, [root, .. runs]);
        var at = Uri.EscapeDataString(start.ToString("O"));

        var trace = await admin.GetFromJsonAsync<JsonElement>($"/api/v1/traces/{root.TraceId}?at={at}");
        var page = await admin.GetFromJsonAsync<JsonElement>(
            $"/api/v1/traces/{root.TraceId}/spans/{runs[0].SpanId}/runs?at={at}&order=slowest&limit=2");

        var spans = trace.GetProperty("spans");
        Assert.Equal(2, spans.GetArrayLength());
        var fold = spans[1].GetProperty("fold");
        Assert.Equal(30, fold.GetProperty("count").GetInt32());
        Assert.Equal(runs[16].SpanId, fold.GetProperty("slowestSpanId").GetString());
        var repeat = trace.GetProperty("summary").GetProperty("repeats")[0];
        Assert.Equal(runs[0].SpanId, repeat.GetProperty("firstSpanId").GetString());
        Assert.Equal("mssql", repeat.GetProperty("dbSystem").GetString());
        Assert.Equal(30, page.GetProperty("total").GetInt32());
        Assert.Equal(runs[16].SpanId, page.GetProperty("runs")[0].GetProperty("spanId").GetString());
        Assert.Equal(2, page.GetProperty("runs").GetArrayLength());
    }

    [Theory]
    [InlineData("0000000000000001", "start", HttpStatusCode.NotFound)]
    [InlineData("zz", "start", HttpStatusCode.BadRequest)]
    [InlineData("0000000000000001", "fastest", HttpStatusCode.BadRequest)]
    public async Task GetRuns_UnknownSpanOrMalformedInput_SaysSo(string spanId, string order, HttpStatusCode expected)
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var response = await admin.GetAsync(new Uri(
            $"/api/v1/traces/00000000000000000000000000000001/spans/{spanId}/runs?order={order}",
            UriKind.Relative));

        Assert.Equal(expected, response.StatusCode);
    }

    [Theory]
    [InlineData("00000000000000000000000000000001", HttpStatusCode.NotFound)]
    [InlineData("not-a-trace-id", HttpStatusCode.BadRequest)]
    public async Task GetTrace_UnknownOrMalformedId_SaysSo(string id, HttpStatusCode expected)
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var response = await admin.GetAsync(new Uri($"/api/v1/traces/{id}", UriKind.Relative));

        Assert.Equal(expected, response.StatusCode);
    }

    private static async Task<TraceListDto> WaitForTracesAsync(HttpClient admin, string path)
    {
        // Spans are written by a background writer a moment after they are accepted.
        for (var attempt = 0; attempt < 50; attempt++)
        {
            var list = await admin.GetFromJsonAsync<TraceListDto>(path);

            if (list!.Items.Count > 0 && list.Items[0].Spans >= 3)
            {
                return list;
            }

            await Task.Delay(100);
        }

        throw new TimeoutException("The trace was not stored.");
    }

    private static async Task<string> CreateKeyAsync(HttpClient admin)
    {
        using var response = await admin.PostAsJsonAsync("/api/v1/ingestion-keys", new { name = "traces" });
        response.EnsureSuccessStatusCode();

        return (await response.Content.ReadFromJsonAsync<CreatedKey>())!.Secret;
    }

    /// <summary>
    /// A checkout that failed in psp-client, as OTLP/JSON: three services, upper-case hex IDs, nanosecond times as
    /// strings, and an exception event.
    /// </summary>
    private static string CheckoutJson(DateTimeOffset start)
    {
        const string trace = "5B8EFFF798038103D269B633813FC60C";

        static string Nanos(DateTimeOffset time, int milliseconds = 0) =>
            ((time.AddMilliseconds(milliseconds) - DateTimeOffset.UnixEpoch).Ticks * 100)
                .ToString(CultureInfo.InvariantCulture);

        static object Text(string key, string value) => new { key, value = new { stringValue = value } };

        static object Resource(string service, object span) => new
        {
            resource = new
            {
                attributes = new[]
                {
                    Text("service.name", service),
                    Text("deployment.environment.name", "production"),
                },
            },
            scopeSpans = new[] { new { spans = new[] { span } } },
        };

        return JsonSerializer.Serialize(new
        {
            resourceSpans = new[]
            {
                Resource("checkout-web", new
                {
                    traceId = trace,
                    spanId = "0000000000000001",
                    name = "POST /api/checkout",
                    kind = 2,
                    startTimeUnixNano = Nanos(start),
                    endTimeUnixNano = Nanos(start, 1840),
                    status = new { code = 2, message = "502" },
                }),
                Resource("psp-client", new
                {
                    traceId = trace,
                    spanId = "0000000000000002",
                    parentSpanId = "0000000000000001",
                    name = "POST /authorize",
                    kind = 2,
                    startTimeUnixNano = Nanos(start, 100),
                    endTimeUnixNano = Nanos(start, 1700),
                    status = new { code = 2 },
                    events = new[]
                    {
                        new
                        {
                            name = "exception",
                            timeUnixNano = Nanos(start, 1690),
                            attributes = new[]
                            {
                                Text("exception.type", "System.TimeoutException"),
                                Text("exception.message", "The PSP did not answer"),
                            },
                        },
                    },
                }),
                Resource("postgres", new
                {
                    traceId = trace,
                    spanId = "0000000000000003",
                    parentSpanId = "0000000000000001",
                    name = "SELECT orders",
                    kind = 3,
                    startTimeUnixNano = Nanos(start, 10),
                    endTimeUnixNano = Nanos(start, 20),
                }),
            },
        });
    }

    private static Task WriteAsync(VeyraApiFactory factory, params Span[] spans) =>
        factory.Services.GetRequiredService<ISpanWriter>().WriteAsync(spans, CancellationToken.None);

    private static Span Child(int trace, int number, DateTimeOffset start) =>
        Root(trace, start, 1) with
        {
            SpanId = number.ToString("x16", CultureInfo.InvariantCulture),
            ParentSpanId = trace.ToString("x16", CultureInfo.InvariantCulture),
            Name = "SELECT",
            Kind = SpanKind.Client,
        };

    private static string Id(int number) => number.ToString("x32", CultureInfo.InvariantCulture);

    private static Span Root(int number, DateTimeOffset start, int milliseconds) => new(
        number.ToString("x32", CultureInfo.InvariantCulture),
        number.ToString("x16", CultureInfo.InvariantCulture),
        null,
        $"GET /{number}",
        SpanKind.Server,
        start,
        TimeSpan.FromMilliseconds(milliseconds),
        SpanStatus.Unset,
        null,
        "payments",
        "production",
        null,
        new Dictionary<string, string>(),
        new Dictionary<string, string>(),
        [],
        [],
        SpanDropped.None);

    private sealed record CreatedKey(string Secret);

    private sealed record TraceListDto(List<TraceItemDto> Items, string? NextCursor);

    private sealed record TraceItemDto(
        string TraceId,
        string Name,
        string Service,
        double DurationMs,
        bool Failed,
        int Spans,
        int FailedSpans,
        CauseDto? Cause,
        List<ShareDto> Services);

    private sealed record CauseDto(string Service, string SpanName, string Message);

    private sealed record ShareDto(string Service, int Spans);

    private sealed record DurationsDto(List<PointDto> Points, int Read, double? P95Ms);

    private sealed record PointDto(DateTimeOffset Start, double DurationMs, bool Failed);

    private sealed record ServiceDto(string Service, int Traces, double P95Ms, int Failed);

    private sealed record SummaryFiguresDto(
        int Traces,
        int Failed,
        int Slow,
        double? P50Ms,
        double? P95Ms,
        int Services,
        int? PreviousTraces);

    private sealed record TraceDto(string TraceId, List<SpanDto> Spans, SummaryDto Summary);

    private sealed record SummaryDto(int Spans, int Failed, double DurationMs, string? Cause);

    private sealed record SpanDto(
        string SpanId,
        string? ParentSpanId,
        string Name,
        string Kind,
        string Status,
        string Service,
        List<EventDto> Events);

    private sealed record EventDto(string Name, Dictionary<string, string> Attributes);
}
