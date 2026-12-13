using Veyra.Query.Topology;
using Veyra.Query.Topology.Maps;

namespace Veyra.Query.Tests.Topology.Maps;

public class TopologyMapLiveTests
{
    private const string _web = "service:production:shop-web";
    private const string _orders = "service:production:orders-api";
    private const string _db = "database:production:orders-db";
    private const string _pay = "service:production:payments-api";
    private const string _secret = "service:production:payroll";
    private const string _gone = "database:production:reports-db";

    private static readonly DateTimeOffset _now = new(2026, 12, 10, 12, 0, 0, TimeSpan.Zero);

    private static readonly TopologyMapDocument _map = new(
        "m1",
        "Production platform",
        [],
        [
            new TopologyMapBlock("fw", "Edge firewall", "network", null, null, 0, 0),
            new TopologyMapBlock("web", "shop-web", "service", _web, null, 200, 0),
            new TopologyMapBlock("orders", "orders-api", "service", _orders, null, 400, 0),
            new TopologyMapBlock("db", "orders-db", "database", _db, null, 600, 0),
            new TopologyMapBlock("pay", "payments-api", "service", _pay, null, 400, 200),
            new TopologyMapBlock("secret", "payroll", "service", _secret, null, 0, 400),
            new TopologyMapBlock("reports", "reports-db", "database", _gone, null, 600, 400),
        ],
        [
            new TopologyMapLine("l1", "fw", "web", "calls"),
            new TopologyMapLine("l2", "web", "orders", "calls"),
            new TopologyMapLine("l3", "orders", "db", "calls"),
            new TopologyMapLine("l4", "orders", "reports", "calls"),
        ]);

    private static readonly TopologyResponse _seen = new(
        _now.AddHours(-1),
        _now,
        [Node(_web, "ok", 0), Node(_orders, "critical", 1), Node(_db, "warning", 2), Node(_pay, "ok", 0), Node(_secret, "ok", 0), Node("http::api.stripe.com", "ok", 0)],
        [
            Edge(_web, _orders, 96),
            Edge(_orders, _db, 40, "failing"),
            Edge(_pay, _db, 12),
            Edge(_pay, "http::api.stripe.com", 4),
            Edge(_secret, _db, 1),
            new TopologyEdgeResponse($"{_db}->{_pay}", _db, _pay, "calls", null, null, null, "ok", "declared"),
        ],
        [],
        null,
        new TopologySummaryResponse(6, 4, 1, null));

    [Fact]
    public void Build_LinkedBlocks_TakeTheirBlocksHealthAndFigures()
    {
        var map = Build(_map);

        Assert.Equal("drawn", State(map, "fw").State);
        var orders = State(map, "orders");
        Assert.Equal(("critical", 1, 1.0), (orders.State, orders.Alerts, orders.CallsPerSecond));
        Assert.Equal("/services/orders-api", orders.Href);
        Assert.Equal("warning", State(map, "db").State);
    }

    [Fact]
    public void Build_Lines_CarryTheCallsSeenBetweenTheirBlocks()
    {
        var map = Build(_map);

        Assert.False(Line(map, "l1").Seen);
        var calls = Line(map, "l2");
        Assert.Equal((true, 96.0, $"{_web}->{_orders}"), (calls.Seen, calls.CallsPerSecond, calls.Edge));
        Assert.Equal("failing", Line(map, "l3").Health);
        Assert.False(Line(map, "l4").Seen);
    }

    [Fact]
    public void Build_DependenciesItDoesNotDraw_AreSuggestedBusiestFirstUnlessDismissed()
    {
        var map = Build(_map);

        // payments-api → orders-db joins two linked blocks; → Stripe goes to one not on the map. Declared lines and
        // what the person may not see are never suggested.
        Assert.Equal([$"{_pay}->{_db}", $"{_pay}->http::api.stripe.com"], map.Suggestions.Select(one => one.Edge));
        var first = map.Suggestions[0];
        Assert.Equal(("pay", "db", "payments-api", "orders-db"), (first.FromBlock, first.ToBlock, first.FromName, first.ToName));
        Assert.Null(map.Suggestions[1].ToBlock);

        var dismissed = Build(_map with { Dismissed = [$"{_pay}->{_db}"] });
        Assert.Equal([$"{_pay}->http::api.stripe.com"], dismissed.Suggestions.Select(one => one.Edge));
    }

    [Fact]
    public void Build_CallerNotOnTheMap_IsSuggestedToTheBlockItCalls()
    {
        const string checkout = "service:production:checkout";
        var seen = _seen with
        {
            Nodes = [.. _seen.Nodes, Node(checkout, "ok", 0)],
            Edges = [.. _seen.Edges, Edge(checkout, _web, 7), Edge(_secret, _web, 2)],
        };

        var map = TopologyMapLive.Build(_map, seen, link => link != _secret, new Dictionary<string, DateTimeOffset>(), _now);

        // A caller not on the map comes in on its own side; one the person may not see is never suggested.
        var caller = map.Suggestions.Single(one => one.From == checkout);
        Assert.Equal((null, "web", "checkout", "shop-web"), (caller.FromBlock, caller.ToBlock, caller.FromName, caller.ToName));
        Assert.DoesNotContain(map.Suggestions, one => one.From == _secret);
    }

    [Fact]
    public void Build_DrawnOnlyBlockNamedLikeABlockSeen_IsMatchedToIt()
    {
        var map = Build(_map with
        {
            Blocks =
            [
                .. _map.Blocks,
                new TopologyMapBlock("stripe", "API.Stripe.com", "vendor", null, null, 800, 0),
                new TopologyMapBlock("again", "Orders API", "service", null, null, 800, 200),
            ],
        });

        // Names match without case, spaces, or punctuation; a block another one on the map stands for is not offered.
        var match = Assert.Single(map.Matches);
        Assert.Equal(("stripe", "http::api.stripe.com", "api.stripe.com"), (match.Block, match.Link, match.Name));
    }

    [Fact]
    public void Build_LinkedBlocks_SayTheirSystemHostAndEnvironment()
    {
        var seen = _seen with
        {
            Nodes = [.. _seen.Nodes.Select(node => node.Id == _pay ? node with { Host = "app-02" } : node)],
            Groups = [new TopologyGroupResponse("system:payments", "system", "Payments", [_pay])],
        };

        var map = TopologyMapLive.Build(_map, seen, link => link != _secret, new Dictionary<string, DateTimeOffset>(), _now);

        var pay = State(map, "pay");
        Assert.Equal(("Payments", "app-02", "production"), (pay.System, pay.Host, pay.Environment));
        Assert.Null(State(map, "fw").Environment);
    }

    [Fact]
    public void Build_BlockThePersonMayNotSee_KeepsItsPlaceWithoutItsNameOrFigures()
    {
        var map = Build(_map);

        var secret = map.Map.Blocks.Single(block => block.Id == "secret");
        Assert.Equal((TopologyMapLive.Unseen, null), (secret.Name, secret.Link));
        Assert.Equal("hidden", State(map, "secret").State);
        Assert.Null(State(map, "secret").CallsPerSecond);
    }

    [Fact]
    public void Build_LinkedBlockNotSeen_IsUnseenThenQuietAfterSevenDays()
    {
        Assert.Equal("unseen", State(Build(_map, _now.AddDays(-2)), "reports").State);

        var quiet = State(Build(_map, _now.AddDays(-8)), "reports");
        Assert.Equal(("quiet", _now.AddDays(-8)), (quiet.State, quiet.LastSeen));
    }

    private static TopologyMapResponse Build(TopologyMapDocument map, DateTimeOffset? reportsSeen = null) =>
        TopologyMapLive.Build(
            map,
            _seen,
            link => link != _secret,
            reportsSeen is { } at ? new Dictionary<string, DateTimeOffset> { [_gone] = at } : new Dictionary<string, DateTimeOffset>(),
            _now);

    private static TopologyMapBlockState State(TopologyMapResponse map, string id) => map.Blocks.Single(block => block.Id == id);

    private static TopologyMapLineState Line(TopologyMapResponse map, string id) => map.Lines.Single(line => line.Id == id);

    private static TopologyNodeResponse Node(string id, string state, int alerts) =>
        new(id, id.Split(':')[0], TopologyMapSeed.NameIn(id), "production", null, "services", 0, "Service", state, alerts, 1, 0.01, 120, $"/services/{TopologyMapSeed.NameIn(id)}");

    private static TopologyEdgeResponse Edge(string from, string to, double rate, string health = "ok") =>
        new($"{from}->{to}", from, to, "calls", rate, 0.01, 200, health, "traces");
}
