using Veyra.Query.City;
using Veyra.Query.Topology;

namespace Veyra.Query.Tests.City;

/// <summary>The city drawn from the topology's one model: districts, lots, buildings, and streets (ADR 0052).</summary>
public class CityLayoutTests
{
    private static readonly DateTimeOffset _now = new(2026, 12, 1, 10, 0, 0, TimeSpan.Zero);

    private static readonly TopologyNodeResponse[] _nodes =
    [
        Node("service:production:web-shop", "entry", "sys-1", calls: 100),
        Node("service:production:orders-api", "services", "sys-1", calls: 1000, state: "critical"),
        Node("service:production:billing", "services", "sys-2", calls: 1, state: "warning"),
        Node("database:production:pg-01", "data", null, calls: null, kind: "database"),
        Node("external::psp.example.com", "data", null, calls: 10, kind: "external"),
    ];

    private static readonly TopologyGroupResponse[] _systems =
    [
        new("sys-1", "system", "Shop", ["service:production:web-shop", "service:production:orders-api"]),
        new("sys-2", "system", "Back office", ["service:production:billing"]),
    ];

    [Fact]
    public void Build_BySystem_DistrictsFollowTheSystemsWithNoSystemLastAndOutsideBeyondTheLimits()
    {
        var city = Build(Model());

        Assert.Equal(
            [("sys-1", "Shop"), ("sys-2", "Back office"), ("none", "No system"), ("outside", "Outside")],
            city.Districts.Select(district => (district.Id, district.Name)));
        var outside = city.Buildings.Single(building => building.NodeId == "external::psp.example.com");
        Assert.Equal("outside", outside.District);
        Assert.True(outside.X > city.LimitX);
        Assert.All(
            city.Buildings.Where(building => building.District != "outside"),
            building => Assert.True(building.X + 2 <= city.LimitX));
        Assert.Equal((1, 1, 3), (city.Criticals, city.Warnings, city.Calm));
    }

    [Fact]
    public void Build_Plots_StandTwoToARowAndGrowARowOfLotsAtATime()
    {
        var many = Enumerable.Range(0, 4)
            .Select(index => Node($"service:production:s{index}", "services", "sys-1", calls: 5))
            .Append(Node("service:production:billing", "services", "sys-2", calls: 1))
            .Append(Node("database:production:pg-01", "data", null, calls: null, kind: "database"))
            .ToArray();
        TopologyGroupResponse[] systems =
        [
            new("sys-1", "system", "Shop", [.. many.Take(4).Select(node => node.Id)]),
            new("sys-2", "system", "Back office", ["service:production:billing"]),
        ];

        var city = Build(Model(many, groups: systems));

        var (shop, back, none) = (city.Districts[0], city.Districts[1], city.Districts[2]);
        Assert.Equal((0d, 0d, 7d, 5d), (shop.X, shop.Y, shop.Width, shop.Depth));
        Assert.Equal((9d, 0d, 3d), (back.X, back.Y, back.Depth));
        // The street runs in front of the row's deepest plot, and the next row starts past it.
        Assert.Equal(6d, shop.Street);
        Assert.Equal(6d, back.Street);
        Assert.Equal((0d, 7d), (none.X, none.Y));
        var fourth = city.Buildings.Single(building => building.NodeId == "service:production:s3");
        Assert.Equal((3, 0.5, 2.5), (fourth.Lot, fourth.X, fourth.Y));
    }

    [Fact]
    public void Build_CallsBetweenDistricts_AddUpIntoOneStreet_AndCallsInsideOneAreAnAlley()
    {
        var edges = new[]
        {
            Edge("service:production:web-shop", "service:production:billing", 10, 0.1),
            Edge("service:production:orders-api", "service:production:billing", 30, 0),
            Edge("service:production:web-shop", "service:production:orders-api", 50, 0),
        };

        var city = Build(Model(edges: edges));

        var street = Assert.Single(city.Streets, one => one.Kind == "street");
        Assert.Equal(("sys-1", "sys-2"), (street.From, street.To));
        Assert.Equal((40d, 0.025, "failing"), (street.CallsPerSecond, street.ErrorRatio, street.Health));
        Assert.Equal(2, street.Edges.Count);
        var shop = city.Districts[0];
        var back = city.Districts[1];
        Assert.Equal(new CityPoint(shop.X + 3.5, shop.Street!.Value), street.Route[0]);
        Assert.Equal(new CityPoint(back.X + 3.5, back.Street!.Value), street.Route[^1]);
        var alley = Assert.Single(city.Streets, one => one.Kind == "alley");
        Assert.Equal(("sys-1", "sys-1", 50d), (alley.From, alley.To, alley.CallsPerSecond));
    }

    [Fact]
    public void Build_Buildings_RiseWithTheirCallsOnALogScale()
    {
        var city = Build(Model());

        int Floors(string name) => city.Buildings.Single(building => building.Name == name).Floors;

        Assert.Equal((2, 2, 6, 8), (Floors("pg-01"), Floors("billing"), Floors("web-shop"), Floors("orders-api")));
        Assert.Equal(0.9, city.Buildings.Single(building => building.Name == "orders-api").Lit, 3);
    }

    [Fact]
    public void Build_LotSeenLatelyButNotInTheWindow_IsAGhost()
    {
        var model = Model();
        var lots = CityLots.Assign([], CityLayout.Placements(model, "system"), _now)
            .Append(new CityLot("service:production:old", "sys-1", 2, "old", "service", "production", _now.AddDays(-2)))
            .ToList();

        var city = CityLayout.Build(model, "system", lots, simple: false);

        var ghost = city.Buildings.Single(building => building.NodeId == "service:production:old");
        Assert.True(ghost.Ghost);
        Assert.Equal(("sys-1", 2), (ghost.District, ghost.Lot));
        Assert.False(city.Buildings.Single(building => building.Name == "web-shop").Ghost);
    }

    [Fact]
    public void Build_Simple_StreetsKeepTheirHealthButNoRates()
    {
        var edges = new[] { Edge("service:production:web-shop", "service:production:billing", 10, 0.1) };

        var city = Build(Model(edges: edges), simple: true);

        var street = Assert.Single(city.Streets);
        Assert.Equal((null, null, "failing"), (street.CallsPerSecond, street.ErrorRatio, street.Health));
    }

    [Fact]
    public void Build_Path_RunsFromTheUsersThroughEachBlockOfIt()
    {
        var model = Model(path: ["service:production:web-shop", "service:production:billing"]);

        var city = Build(model);

        var shop = city.Buildings.Single(building => building.Name == "web-shop");
        var billing = city.Buildings.Single(building => building.Name == "billing");
        Assert.Equal(city.Users, city.PathRoute![0]);
        Assert.Contains(new CityPoint(shop.X + 1, shop.Y + 1), city.PathRoute);
        Assert.Equal(new CityPoint(billing.X + 1, billing.Y + 1), city.PathRoute[^1]);
    }

    [Fact]
    public void Build_ByHost_AHostWithAnAlertButNoBlockIsADistrictWithItsState()
    {
        TopologyGroupResponse[] hosts = [new("host:web-09", "host", "web-09", [], State: "critical", Alerts: 1)];

        var city = Build(Model(groups: hosts), "host");

        var web09 = Assert.Single(city.Districts, district => district.Id == "host:web-09");
        Assert.Equal(("critical", 3d), (web09.State, web09.Depth));
        Assert.Equal("No host", city.Districts.Single(district => district.Id == "none").Name);
    }

    private static CityResponse Build(TopologyResponse model, string group = "system", bool simple = false) =>
        CityLayout.Build(model, group, CityLots.Assign([], CityLayout.Placements(model, group), _now), simple);

    private static TopologyResponse Model(
        TopologyNodeResponse[]? nodes = null,
        TopologyEdgeResponse[]? edges = null,
        TopologyGroupResponse[]? groups = null,
        string[]? path = null) => new(
        _now.AddHours(-1),
        _now,
        nodes ?? _nodes,
        edges ?? [],
        groups ?? _systems,
        null,
        new TopologySummaryResponse(0, 0, 0, null),
        [],
        false,
        path);

    private static TopologyNodeResponse Node(
        string id,
        string column,
        string? system,
        double? calls,
        string state = "ok",
        string kind = "service") => new(
        id,
        kind,
        id.Split(':')[2],
        kind == "external" ? null : "production",
        null,
        column,
        0,
        "Service",
        state,
        state == "ok" ? 0 : 1,
        calls,
        null,
        null,
        null,
        system);

    private static TopologyEdgeResponse Edge(string from, string to, double calls, double errors) => new(
        $"{from}->{to}",
        from,
        to,
        "calls",
        calls,
        errors,
        20,
        errors >= 0.05 ? "failing" : errors >= 0.01 ? "degraded" : "ok",
        "traces",
        null,
        null);
}
