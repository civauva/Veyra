using Veyra.Core.Traces;
using Veyra.Query.Traces;

namespace Veyra.Query.Tests.Traces;

/// <summary>A service's calls, route by route, as its screen shows them (VEY-99).</summary>
public class RouteCallsViewTests
{
    [Fact]
    public void Build_Calls_AreGroupedByRouteTheBusiestFirst()
    {
        var view = RouteCallsView.Build(new RouteCalls(
            40,
            [
                Call("/orders", RouteCallKind.Database, "SELECT customers", 30, 360, most: 12, totalMs: 720),
                Call("/orders", RouteCallKind.Http, "psp.example.com", 30, 30, most: 1, totalMs: 300),
                Call("/health", RouteCallKind.Database, "SELECT 1", 10, 10, most: 1, totalMs: 10),
                Call("/orders", RouteCallKind.Database, "SELECT orders", 30, 30, most: 1, totalMs: 90),
            ]));

        Assert.Equal(40, view.Requests);
        Assert.Equal(["/orders", "/health"], view.Routes.Select(route => route.Route));
        var orders = view.Routes[0];
        Assert.Equal(("GET", 30, 1110.0, true), (orders.Method, orders.Requests, orders.TotalMs, orders.NPlusOne));
        Assert.Equal(["SELECT customers", "SELECT orders"], orders.Statements.Select(call => call.Target));
        Assert.Equal(["psp.example.com"], orders.Hosts.Select(call => call.Target));

        var customers = orders.Statements[0];
        Assert.Equal((12.0, 12, true), (customers.CallsPerRequest, customers.MostPerRequest, customers.NPlusOne));
        Assert.False(orders.Statements[1].NPlusOne);
        Assert.False(view.Routes[1].NPlusOne);
    }

    [Fact]
    public void Build_ManyTargets_KeepsTheLongestFivePerRouteAndKind()
    {
        var calls = Enumerable.Range(1, 8)
            .Select(index => Call("/orders", RouteCallKind.Database, $"SELECT t{index}", 10, 10, 1, index * 10))
            .ToList();

        var view = RouteCallsView.Build(new RouteCalls(10, calls));

        Assert.Equal(
            ["SELECT t8", "SELECT t7", "SELECT t6", "SELECT t5", "SELECT t4"],
            view.Routes[0].Statements.Select(call => call.Target));
        Assert.Equal(8, view.Routes[0].StatementCount);
    }

    private static RouteCall Call(
        string route,
        RouteCallKind kind,
        string target,
        int requests,
        int calls,
        int most,
        double totalMs) =>
        new(
            route,
            "GET",
            kind,
            target,
            requests,
            requests,
            calls,
            most,
            TimeSpan.FromMilliseconds(totalMs),
            TimeSpan.FromMilliseconds(totalMs / calls));
}
