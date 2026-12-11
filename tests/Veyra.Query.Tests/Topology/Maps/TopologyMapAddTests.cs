using Veyra.Query.Topology.Maps;

namespace Veyra.Query.Tests.Topology.Maps;

public class TopologyMapAddTests
{
    private const string _web = "service:production:shop-web";
    private const string _orders = "service:production:orders-api";
    private const string _db = "database:production:orders-db";

    private static readonly TopologyMapDocument _map = new(
        "m1",
        "Production platform",
        [new TopologyZone("app", "App tier", "plain", null, 0, 0, 400, 300)],
        [new TopologyMapBlock("b7", "orders-api", "service", _orders, "app", 20, 40)],
        [],
        Version: 3);

    [Fact]
    public void Apply_SelectedBlocksAndLines_AddsThemLinkedIntoTheZoneOnce()
    {
        var addition = new TopologyMapAddition(
            3,
            "app",
            [new TopologyMapAddedBlock(_web, "shop-web", 10, 20), new TopologyMapAddedBlock(_orders, "orders-api", 0, 0), new TopologyMapAddedBlock(_db, "orders-db", 300, 20)],
            [new TopologyMapAddedLine(_web, _orders, "calls"), new TopologyMapAddedLine(_orders, _db, "reads"), new TopologyMapAddedLine(_web, _orders, "calls")]);

        var (map, blocks, lines, already) = TopologyMapAdd.Apply(_map, addition, _ => true);

        Assert.Equal((2, 2, 1), (blocks, lines, already));
        var web = map.Blocks.Single(block => block.Link == _web);
        Assert.Equal(("b8", "service", "app", 10d, 20d), (web.Id, web.Kind, web.Zone, web.X, web.Y));
        Assert.Equal("database", map.Blocks.Single(block => block.Link == _db).Kind);
        Assert.Contains(map.Lines, line => line.From == "b8" && line.To == "b7" && line.Kind == "calls");
        Assert.Contains(map.Lines, line => line.From == "b7" && line.Kind == "reads");
        Assert.Null(TopologyMapRules.Problem(map));
    }

    [Fact]
    public void Apply_BlockThePersonMayNotSee_IsNeitherAddedNorCounted()
    {
        // orders-api is on the map already; a person who may not see it learns nothing from adding it.
        var addition = new TopologyMapAddition(3, null, [new TopologyMapAddedBlock(_orders, "orders-api", 0, 0), new TopologyMapAddedBlock(_db, "orders-db", 0, 0)], []);

        var (map, blocks, _, already) = TopologyMapAdd.Apply(_map, addition, link => link == _web);

        Assert.Equal((0, 0), (blocks, already));
        Assert.Single(map.Blocks);
    }

    [Fact]
    public void Apply_LineWithAnEndNotOnTheMap_IsLeftOut()
    {
        var addition = new TopologyMapAddition(3, null, [], [new TopologyMapAddedLine(_orders, _db, "calls")]);

        var (map, _, lines, _) = TopologyMapAdd.Apply(_map, addition, _ => true);

        Assert.Equal(0, lines);
        Assert.Empty(map.Lines);
    }
}
