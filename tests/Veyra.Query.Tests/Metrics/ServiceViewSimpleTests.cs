using Veyra.Query.Metrics;
using Veyra.Query.Metrics.Api;

namespace Veyra.Query.Tests.Metrics;

/// <summary>What the Simple view of a service's page is sent (ADR 0058): its short list of routes.</summary>
public sealed class ServiceViewSimpleTests
{
    [Fact]
    public void Simple_TenRoutes_KeepsTheFiveBusiest()
    {
        var routes = Enumerable.Range(1, 10)
            .Select(index => new RouteResponse("GET", $"/r{index}", 11 - index, 0.1, 0))
            .ToList();

        var simple = ServiceView.Simple(Response(routes));

        Assert.Equal(["/r1", "/r2", "/r3", "/r4", "/r5"], simple.Routes.Select(route => route.Route));
    }

    [Fact]
    public void Simple_FewRoutes_KeepsThemAll()
    {
        var simple = ServiceView.Simple(Response([new RouteResponse(null, "/only", 1, null, null)]));

        Assert.Single(simple.Routes);
    }

    private static ServiceMetricsResponse Response(IReadOnlyList<RouteResponse> routes)
    {
        var line = new ChartLineResponse("p95", null, []);
        var card = new ServiceCardResponse("orders", null, null, 1, DateTimeOffset.UnixEpoch, 1, 0.1, 0, null, null, line);

        return new ServiceMetricsResponse(card, "1h", 60, [], [], [], routes, [], []);
    }
}
