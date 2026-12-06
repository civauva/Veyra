using Microsoft.Extensions.Time.Testing;
using Veyra.Core.Security;
using Veyra.Query.Metrics;
using Veyra.Query.Routes;
using Veyra.Query.Tests.Metrics;
using static Veyra.Query.Tests.Metrics.MetricTestData;

namespace Veyra.Query.Tests.Routes;

public class RouteViewBuilderTests
{
    // 12:04:20 UTC: a 15-minute range has one-minute steps from 11:50 to 12:04.
    private static readonly DateTimeOffset _now = new(2026, 11, 10, 12, 4, 20, TimeSpan.Zero);
    private static readonly DateTimeOffset _baseline = new(2026, 11, 10, 11, 59, 0, TimeSpan.Zero);

    private readonly FakeMetricSearch _store = new();

    [Fact]
    public async Task LatencyMapAsync_Histograms_CountEachStepPerDurationBucket()
    {
        Grow(_store, _store.Add(Durations("orders", 200, _now)), _baseline, 6, [120, 30, 6]);

        var map = (await Builder().LatencyMapAsync(Orders(), "15m", ReadScope.Everything, default))!;

        Assert.Equal([100d, 1000d], map.BoundsMs);
        Assert.Equal(15, map.Columns.Count);
        Assert.Equal(60, map.BucketSeconds);

        var noon = Assert.Single(map.Columns, column => column.At == _baseline.AddMinutes(1));
        Assert.Equal([120L, 30, 6], noon.Counts);
        Assert.Equal(156, noon.Requests);
        Assert.NotNull(noon.P95Ms);

        var empty = Assert.Single(map.Columns, column => column.At == _baseline);
        Assert.Equal([0L, 0, 0], empty.Counts);
        Assert.Null(empty.P95Ms);
        Assert.Equal((5 * 156, 120L), (map.Requests, map.MaxCount));
    }

    [Fact]
    public async Task LatencyMapAsync_OneRoute_CountsOnlyItsRequests()
    {
        Grow(_store, _store.Add(Durations("orders", 200, _now)), _baseline, 6, [120, 0, 0]);
        Grow(_store, _store.Add(Durations("orders", 200, _now, route: "/pay")), _baseline, 6, [0, 0, 4]);

        var map = (await Builder().LatencyMapAsync(
            Orders() with { Route = "/pay" },
            "15m",
            ReadScope.Everything,
            default))!;

        Assert.Equal(20, map.Requests);
        Assert.All(map.Columns.Where(column => column.Requests > 0), column => Assert.Equal([0L, 0, 4], column.Counts));
    }

    [Fact]
    public async Task LatencyMapAsync_StepsAsked_HasThatManyColumnsAtMost()
    {
        Grow(_store, _store.Add(Durations("orders", 200, _now)), _baseline, 6, [1, 0, 0]);

        var map = (await Builder().LatencyMapAsync(
            Orders(),
            new MetricSpan("15m") { Steps = 12 },
            ReadScope.Everything,
            default))!;

        Assert.Equal(300, map.BucketSeconds);
        Assert.True(map.Columns.Count <= 12);
    }

    [Fact]
    public async Task LatencyMapAsync_ServiceOutsideTheEnvironmentsSeen_IsNotFound()
    {
        Grow(_store, _store.Add(Durations("orders", 200, _now)), _baseline, 6, [1, 0, 0]);
        var staging = new ReadScope(new HashSet<string> { "staging" });

        Assert.Null(await Builder().LatencyMapAsync(Orders(), "15m", staging, default));
    }

    [Fact]
    public async Task TableAsync_DefaultOrder_IsTheSlowestFirst()
    {
        Grow(_store, _store.Add(Durations("orders", 200, _now)), _baseline, 6, [120, 0, 0]);
        Grow(_store, _store.Add(Durations("orders", 200, _now, route: "/pay")), _baseline, 6, [0, 0, 10]);

        var table = (await Builder().TableAsync(Orders(), "15m", null, RouteSort.Default, false, ReadScope.Everything, default))!;

        Assert.Equal("-p95", table.Sort);
        Assert.Equal(["/pay", "/orders"], table.Routes.Select(route => route.Route));
        Assert.Equal(2, table.Total);
        Assert.Equal(1000, table.Routes[0].P95Ms);
        Assert.Equal(15, table.Routes[0].P95.Points.Count);
    }

    [Theory]
    [InlineData("requests", "/pay")]
    [InlineData("-requests", "/orders")]
    [InlineData("route", "/orders")]
    [InlineData("-route", "/pay")]
    [InlineData("errors", "/orders")]
    [InlineData("-errors", "/pay")]
    [InlineData("-share", "/pay")]
    [InlineData("share", "/orders")]
    public async Task TableAsync_SortedByAColumn_ComesInItsOrder(string order, string first)
    {
        Grow(_store, _store.Add(Durations("orders", 200, _now)), _baseline, 6, [120, 0, 0]);
        Grow(_store, _store.Add(Durations("orders", 500, _now, route: "/pay")), _baseline, 6, [0, 0, 10]);
        Assert.True(RouteSort.TryParse(order, out var sort));

        var table = (await Builder().TableAsync(Orders(), "15m", null, sort!, false, ReadScope.Everything, default))!;

        Assert.Equal(first, table.Routes[0].Route);
        Assert.Equal(order, table.Sort);
    }

    [Fact]
    public async Task TableAsync_Figures_CountRatesErrorsAndShareOfTime()
    {
        Grow(_store, _store.Add(Durations("orders", 200, _now)), _baseline, 6, [120, 0, 0]);
        Grow(_store, _store.Add(Durations("orders", 500, _now, route: "/pay")), _baseline, 6, [0, 0, 10]);

        var table = (await Builder().TableAsync(Orders(), "15m", null, RouteSort.Default, false, ReadScope.Everything, default))!;
        var pay = table.Routes.Single(route => route.Route == "/pay");
        var orders = table.Routes.Single(route => route.Route == "/orders");

        Assert.Equal(50, pay.Requests);
        Assert.Equal(1, pay.ErrorRatio);
        Assert.Equal(0, orders.ErrorRatio);
        Assert.Equal(600, orders.Requests);

        // Without a stored sum, a bucket's requests count at its middle: 50 ms below 100 ms, and the highest bound,
        // 1 s, above it. 600 × 0.05 s against 50 × 1 s.
        Assert.Equal(30, orders.TotalSeconds, 6);
        Assert.Equal(50, pay.TotalSeconds, 6);
        Assert.Equal(50 / 80d, pay.ShareOfTime!.Value, 6);
        Assert.Equal(600 / ((_now - _now.AddMinutes(-15)).TotalMinutes), orders.RequestsPerMinute, 6);
    }

    [Fact]
    public async Task TableAsync_Pick_CountsOnlyItsSteps()
    {
        Grow(_store, _store.Add(Durations("orders", 200, _now)), _baseline, 6, [10, 0, 0]);
        var pick = new RoutePick(_baseline.AddMinutes(3), _baseline.AddMinutes(5));

        var table = (await Builder().TableAsync(Orders(), "15m", pick, RouteSort.Default, false, ReadScope.Everything, default))!;

        var row = Assert.Single(table.Routes);
        Assert.Equal(20, row.Requests);
        Assert.Equal(10, row.RequestsPerMinute, 6);
        Assert.Equal((pick.From, pick.To), (table.PickFrom, table.PickTo));
        Assert.Equal(15, row.P95.Points.Count);
    }

    [Theory]
    [InlineData(100d, 1000d, 8L)]
    [InlineData(1000d, null, 4L)]
    [InlineData(0d, 1000d, 28L)]
    public async Task TableAsync_PickWithADurationBand_CountsOnlyItsBuckets(double low, double? high, long requests)
    {
        // A heat map cell is a window and a band of durations (ADR 0058): the routes list only the requests in both.
        Grow(_store, _store.Add(Durations("orders", 200, _now)), _baseline, 6, [10, 4, 2]);
        var pick = new RoutePick(_baseline.AddMinutes(3), _baseline.AddMinutes(5), low, high);

        var table = (await Builder().TableAsync(Orders(), "15m", pick, RouteSort.Default, false, ReadScope.Everything, default))!;

        Assert.Equal(requests, Assert.Single(table.Routes).Requests);
    }

    [Fact]
    public async Task TableAsync_PeriodBefore_IsTheUsual()
    {
        // From 11:30: the period before the window, 11:35 to 11:50, adds 10 a minute, as the window does.
        Grow(_store, _store.Add(Durations("orders", 200, _now)), _baseline.AddMinutes(-29), 35, [10, 0, 0]);

        var table = (await Builder().TableAsync(Orders(), "15m", null, RouteSort.Default, false, ReadScope.Everything, default))!;

        var row = Assert.Single(table.Routes);
        Assert.Equal(10, row.UsualRequestsPerMinute!.Value, 6);
        Assert.NotNull(row.UsualP95Ms);
    }

    [Fact]
    public async Task TableAsync_Simple_KeepsFiveRows()
    {
        for (var route = 0; route < 8; route++)
        {
            Grow(_store, _store.Add(Durations("orders", 200, _now, route: $"/r{route}")), _baseline, 6, [route + 1, 0, 0]);
        }

        var table = (await Builder().TableAsync(Orders(), "15m", null, RouteSort.Default, true, ReadScope.Everything, default))!;

        Assert.Equal(5, table.Routes.Count);
        Assert.Equal(8, table.Total);
    }

    [Fact]
    public async Task RouteAsync_OneRoute_HasItsRowLinesAndUsualErrors()
    {
        Grow(_store, _store.Add(Durations("orders", 200, _now)), _baseline, 6, [8, 0, 0]);
        Grow(_store, _store.Add(Durations("orders", 500, _now)), _baseline, 6, [2, 0, 0]);
        Grow(_store, _store.Add(Durations("orders", 200, _now, route: "/pay")), _baseline, 6, [0, 0, 10]);

        var route = (await Builder().RouteAsync(
            Orders() with { Route = "/orders", Method = "GET" },
            "15m",
            ReadScope.Everything,
            default))!;

        Assert.Equal(("GET", "/orders"), (route.Row.Method, route.Row.Route));
        Assert.Equal(50, route.Row.Requests);
        Assert.Equal(0.2, route.Row.ErrorRatio!.Value, 6);
        Assert.Null(route.UsualErrorRatio);
        Assert.Equal(["p50", "p95", "p99"], route.Latency.Select(line => line.Label));
        Assert.Equal(["ok", "4xx", "5xx"], route.Requests.Select(line => line.Label));
        Assert.Equal(2, route.Requests[2].Latest!.Value, 6);
    }

    [Fact]
    public async Task RouteAsync_UnknownRoute_IsNotFound()
    {
        Grow(_store, _store.Add(Durations("orders", 200, _now)), _baseline, 6, [8, 0, 0]);

        Assert.Null(await Builder().RouteAsync(
            Orders() with { Route = "/nowhere" },
            "15m",
            ReadScope.Everything,
            default));
    }

    private static RouteSelection Orders() => new("orders", null, null, null);

    private RouteViewBuilder Builder() => new(_store, new FakeTimeProvider(_now));
}
