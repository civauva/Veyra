using Veyra.Query.Topology.Catalog;
using Veyra.Query.Topology.Maps;

namespace Veyra.Query.Tests.Topology.Maps;

public class TopologyMapSeedTests
{
    private const string _orders = "service:production:orders-api";
    private const string _db = "database:production:orders-db";
    private const string _stripe = "http::api.stripe.com";

    [Fact]
    public void From_EmptyCatalog_IsNull()
    {
        Assert.Null(TopologyMapSeed.From(TopologyCatalog.Empty, "m1", new Dictionary<string, string>()));
    }

    [Fact]
    public void From_SystemsPlacesAndDeclaredLines_KeepsTheArrangementAsZonesBlocksAndLines()
    {
        var catalog = new TopologyCatalog(
            [new TopologySystem("shop", "Shop", "critical")],
            [new TopologyNodeSetting(_orders, "shop", "critical", null, false), new TopologyNodeSetting(_db, "shop", null, null, false)],
            [new TopologyDeclaredEdge(_orders, _stripe, "calls", "critical", "Payments go out here"), new TopologyDeclaredEdge(_orders, _db, "writes", null, null)],
            GroupPlaces: [new TopologyGroupPlace("system", "shop", 100, 50, 300, 200, null)],
            BlockPlaces: [new TopologyBlockPlace("system", _orders, "shop", 20, 60)]);

        var map = TopologyMapSeed.From(catalog, "m1", new Dictionary<string, string> { [_orders] = "orders-api" });

        Assert.NotNull(map);
        Assert.Equal(("m1", "Topology"), (map.Id, map.Name));
        var zone = Assert.Single(map.Zones);
        Assert.Equal(("Shop", "system", 100d, 50d), (zone.Name, zone.Kind, zone.X, zone.Y));

        // The placed block keeps its place from the system's corner; the other takes a free slot in its zone.
        var orders = map.Blocks.Single(block => block.Link == _orders);
        Assert.Equal(("orders-api", "service", zone.Id, 120d, 110d, "critical"), (orders.Name, orders.Kind, orders.Zone, orders.X, orders.Y, orders.Criticality));
        var db = map.Blocks.Single(block => block.Link == _db);
        Assert.Equal(("orders-db", "database", zone.Id), (db.Name, db.Kind, db.Zone));

        // A declared block outside every system is on the map too, in no zone.
        var stripe = map.Blocks.Single(block => block.Link == _stripe);
        Assert.Equal(("outside", null), (stripe.Kind, stripe.Zone));

        // The zone grows to hold its blocks; the lines keep their criticality and note, in a topology map's words.
        Assert.All(map.Blocks.Where(block => block.Zone == zone.Id), block => Assert.True(block.X + 170 <= zone.X + zone.Width && block.Y + 90 <= zone.Y + zone.Height));
        Assert.Contains(map.Lines, line => line.From == orders.Id && line.To == stripe.Id && line is { Kind: "calls", Criticality: "critical", Note: "Payments go out here" });
        Assert.Contains(map.Lines, line => line.From == orders.Id && line.To == db.Id && line.Kind == "sends");
        Assert.Null(TopologyMapRules.Problem(map));
    }

    [Fact]
    public void From_HiddenBlockInASystem_IsLeftOut()
    {
        var catalog = new TopologyCatalog(
            [new TopologySystem("shop", "Shop", null)],
            [new TopologyNodeSetting(_orders, "shop", null, null, Hidden: true)],
            []);

        var map = TopologyMapSeed.From(catalog, "m1", new Dictionary<string, string>());

        Assert.NotNull(map);
        Assert.Empty(map.Blocks);
        Assert.Single(map.Zones);
    }

    [Fact]
    public void Within_MapLargerThanTheRules_KeepsTheFirstBlocksAndTheirLines()
    {
        var blocks = Enumerable.Range(0, TopologyMapRules.MaxBlocks + 5)
            .Select(index => new TopologyMapBlock($"b{index}", $"block {index}", "service", $"service:production:s{index}", null, index * 200, 0))
            .ToList();
        var lines = new[] { new TopologyMapLine("l1", "b0", "b1", "calls"), new TopologyMapLine("l2", "b0", $"b{TopologyMapRules.MaxBlocks + 2}", "calls") };

        var map = TopologyMapSeed.Within(new TopologyMapDocument("m", "Topology", [], blocks, lines));

        Assert.Equal(TopologyMapRules.MaxBlocks, map.Blocks.Count);
        Assert.Equal(["l1"], map.Lines.Select(line => line.Id));
        Assert.Null(TopologyMapRules.Problem(map));
    }
}
