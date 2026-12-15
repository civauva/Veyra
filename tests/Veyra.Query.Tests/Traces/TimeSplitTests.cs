using Veyra.Core.Traces;
using Veyra.Query.Traces;

namespace Veyra.Query.Tests.Traces;

/// <summary>Where a trace's time went, by layer, from durations only (ADR 0086).</summary>
public class TimeSplitTests
{
    private static readonly DateTimeOffset _browserClock = new(2026, 12, 15, 12, 0, 0, TimeSpan.Zero);

    // The server's clock is 7 seconds behind the browser's, so nothing may compare the two.
    private static readonly DateTimeOffset _serverClock = _browserClock.AddSeconds(-7);

    [Fact]
    public void Of_ClickToPaint_SplitsByLayer()
    {
        // The click (0-1840) calls the API (120-450); the API (shop-api, 300 ms in its own clock) runs a query of
        // 190 ms and calls payments-api for 40 ms; the browser then draws the answer until 1840.
        Span[] trace =
        [
            Browser("click", null, 0, 1840, action: "Save order"),
            Fetch("fetch", "click", 120, 330),
            Server("api", "fetch", 0, 300),
            Database("q", "api", 20, 190),
            Other("pay", "api", 220, 40, "payments-api"),
        ];

        var split = TimeSplit.Of(trace)!;

        Assert.Equal(1840, split.TotalMs, 3);
        Assert.Equal(1840 - 330, split.BrowserMs, 3);
        Assert.Equal(120, split.BrowserBeforeMs, 3);
        Assert.Equal(1840 - 450, split.BrowserAfterMs, 3);
        Assert.Equal(30, split.NetworkMs, 3);
        Assert.Equal(300 - 190 - 40, split.BackendMs, 3);
        Assert.Equal(190, split.DatabaseMs, 3);
        Assert.Equal(40, split.OtherMs, 3);
        Assert.Equal("click", split.StartsAt);
        Assert.Equal("Save order", split.Action);
        Assert.Equal(1, split.Statements);
        Assert.Equal(["payments-api"], split.OtherTargets);
    }

    [Fact]
    public void Of_LayersAlwaysAddUpToTheTotal()
    {
        Span[] trace =
        [
            Browser("click", null, 0, 1000),
            Fetch("fetch", "click", 100, 600),
            Server("api", "fetch", 0, 500),
            Database("q", "api", 100, 200),
        ];

        var split = TimeSplit.Of(trace)!;

        Assert.Equal(
            split.TotalMs,
            split.BrowserMs + split.NetworkMs + split.BackendMs + split.DatabaseMs + split.OtherMs,
            3);
    }

    [Fact]
    public void Of_ParallelQueries_AreNotCountedTwice()
    {
        // Two queries of 100 ms run side by side in a request of 150 ms: 100 ms of database, 50 of backend.
        Span[] trace =
        [
            Server("api", null, 0, 150),
            Database("q1", "api", 20, 100),
            Database("q2", "api", 20, 100),
        ];

        var split = TimeSplit.Of(trace)!;

        Assert.Equal(100, split.DatabaseMs, 3);
        Assert.Equal(50, split.BackendMs, 3);
        Assert.Equal("server", split.StartsAt);
        Assert.Equal(2, split.Statements);
    }

    [Fact]
    public void Of_ServerLongerThanItsFetch_HasNoNegativeNetwork()
    {
        // Clocks run at slightly different rates: the server says 210 ms, the browser 200.
        Span[] trace =
        [
            Fetch("fetch", null, 0, 200),
            Server("api", "fetch", 0, 210),
        ];

        var split = TimeSplit.Of(trace)!;

        Assert.Equal(0, split.NetworkMs, 3);
        Assert.Equal(200, split.BackendMs, 3);
        Assert.Equal("fetch", split.StartsAt);
    }

    [Fact]
    public void Of_FetchWithoutATracedServer_IsAnOtherCall()
    {
        Span[] trace =
        [
            Browser("click", null, 0, 500),
            Fetch("fetch", "click", 50, 300, host: "maps.example.com"),
        ];

        var split = TimeSplit.Of(trace)!;

        Assert.Equal(300, split.OtherMs, 3);
        Assert.Equal(0, split.NetworkMs, 3);
        Assert.Equal(["maps.example.com"], split.OtherTargets);
    }

    [Fact]
    public void Of_ResourceTiming_NamesTheNetworkParts()
    {
        var fetch = Fetch("fetch", null, 0, 400) with
        {
            Events =
            [
                Event("domainLookupStart", 1),
                Event("domainLookupEnd", 11),
                Event("connectStart", 11),
                Event("secureConnectionStart", 21),
                Event("connectEnd", 61),
            ],
        };

        var split = TimeSplit.Of([fetch, Server("api", "fetch", 0, 300)])!;

        Assert.Equal(100, split.NetworkMs, 3);
        Assert.Equal((10, 50, 40), (split.Network!.DnsMs, split.Network.ConnectMs, split.Network.TlsMs));
    }

    [Fact]
    public void Of_NoResourceTiming_LeavesTheNetworkPartsOut()
    {
        var split = TimeSplit.Of([Fetch("fetch", null, 0, 400), Server("api", "fetch", 0, 300)])!;

        Assert.Null(split.Network);
    }

    [Fact]
    public void Of_ParallelFetches_ShareTheTimeTheyCoverTogether()
    {
        // Two calls of 200 ms side by side, each 150 ms on the server: they cover 200 ms together, so their splits
        // (100 ms of network and 300 of backend in all) are halved, and the click still adds up to its own 300 ms.
        Span[] trace =
        [
            Browser("click", null, 0, 300),
            Fetch("f1", "click", 50, 200),
            Server("s1", "f1", 0, 150),
            Fetch("f2", "click", 50, 200),
            Server("s2", "f2", 0, 150),
        ];

        var split = TimeSplit.Of(trace)!;

        Assert.Equal(100, split.BrowserMs, 3);
        Assert.Equal(50, split.NetworkMs, 3);
        Assert.Equal(150, split.BackendMs, 3);
    }

    [Fact]
    public void Of_ChildOutsideItsParent_IsClippedToIt()
    {
        // The query's host clock runs ahead: it seems to end 50 ms after the request.
        Span[] trace =
        [
            Server("api", null, 0, 100),
            Database("q", "api", 50, 100),
        ];

        var split = TimeSplit.Of(trace)!;

        Assert.Equal(100, split.TotalMs, 3);
        Assert.Equal(50, split.DatabaseMs, 3);
        Assert.Equal(50, split.BackendMs, 3);
    }

    [Fact]
    public void Of_OrphanRoot_UsesTheLongestTop()
    {
        // The click never arrived; the fetch names it as its parent.
        Span[] trace =
        [
            Fetch("fetch", "click", 0, 400),
            Server("api", "fetch", 0, 300),
            Server("late", "gone", 0, 10),
        ];

        var split = TimeSplit.Of(trace)!;

        Assert.Equal(400, split.TotalMs, 3);
        Assert.Equal("fetch", split.StartsAt);
    }

    [Fact]
    public void Of_ServiceCallingAService_CountsTheCalledServiceAsBackend()
    {
        Span[] trace =
        [
            Server("api", null, 0, 200),
            Other("call", "api", 0, 200, "stock-api"),
            Server("stock", "call", 10, 180),
            Database("q", "stock", 10, 100),
        ];

        var split = TimeSplit.Of(trace)!;

        Assert.Equal(100, split.DatabaseMs, 3);
        Assert.Equal(80, split.BackendMs, 3);
        Assert.Equal(20, split.OtherMs, 3);
    }

    [Fact]
    public void Of_NoSpans_IsNull()
    {
        Assert.Null(TimeSplit.Of([]));
    }

    private static SpanEvent Event(string name, double atMs) =>
        new(_browserClock.AddMilliseconds(atMs), name, new Dictionary<string, string>());

    [Fact]
    public void LayerName_EachKindOfSpan_IsItsLayer()
    {
        Assert.Equal("browser", TimeSplit.LayerName(Browser("a", null, 0, 10)));
        Assert.Equal("network", TimeSplit.LayerName(Fetch("b", "a", 0, 10)));
        Assert.Equal("backend", TimeSplit.LayerName(Server("c", "b", 0, 10)));
        Assert.Equal("database", TimeSplit.LayerName(Database("d", "c", 0, 10)));
        Assert.Equal("other", TimeSplit.LayerName(Other("e", "c", 0, 10, "payments-api")));
    }

    private static Span Browser(string id, string? parent, double startMs, double durationMs, string? action = null) =>
        Make(
            id,
            parent,
            "shop-web",
            SpanKind.Internal,
            _browserClock.AddMilliseconds(startMs),
            durationMs,
            action is null ? [] : [("veyra.action", action)],
            browser: true);

    private static Span Fetch(string id, string? parent, double startMs, double durationMs, string host = "shop.example.com") =>
        Make(
            id,
            parent,
            "shop-web",
            SpanKind.Client,
            _browserClock.AddMilliseconds(startMs),
            durationMs,
            [("http.request.method", "POST"), ("url.full", $"https://{host}/api/orders")],
            browser: true);

    private static Span Server(string id, string? parent, double startMs, double durationMs) =>
        Make(id, parent, "shop-api", SpanKind.Server, _serverClock.AddMilliseconds(startMs), durationMs, []);

    private static Span Database(string id, string? parent, double startMs, double durationMs) =>
        Make(
            id,
            parent,
            "shop-api",
            SpanKind.Client,
            _serverClock.AddMilliseconds(startMs),
            durationMs,
            [("db.system.name", "microsoft.sql_server"), ("db.query.summary", "SELECT orders")]);

    private static Span Other(string id, string? parent, double startMs, double durationMs, string peer) =>
        Make(
            id,
            parent,
            "shop-api",
            SpanKind.Client,
            _serverClock.AddMilliseconds(startMs),
            durationMs,
            [("http.request.method", "POST"), ("peer.service", peer)]);

    private static Span Make(
        string id,
        string? parent,
        string service,
        SpanKind kind,
        DateTimeOffset start,
        double durationMs,
        (string Key, string Value)[] attributes,
        bool browser = false) =>
        new(
            "t",
            id,
            parent,
            id,
            kind,
            start,
            TimeSpan.FromMilliseconds(durationMs),
            SpanStatus.Unset,
            null,
            service,
            "production",
            null,
            attributes.ToDictionary(pair => pair.Key, pair => pair.Value),
            browser
                ? new Dictionary<string, string> { ["telemetry.sdk.language"] = "webjs" }
                : new Dictionary<string, string> { ["telemetry.sdk.language"] = "dotnet" },
            [],
            [],
            new SpanDropped(0, 0, 0));
}
