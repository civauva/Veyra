using Veyra.Query.Topology.Catalog;

namespace Veyra.Query.Tests.Topology;

/// <summary>What a saved topology catalog must hold (VEY-125, ADR 0043).</summary>
public class TopologyCatalogRulesTests
{
    private static readonly TopologyCatalog _good = new(
        [new TopologySystem("sys-1", "Shop", "critical")],
        [
            new TopologyNodeSetting(
                "service:production:orders-api",
                "sys-1",
                "critical",
                new TopologyPoint(10, 20),
                false),
        ],
        [
            new TopologyDeclaredEdge(
                "service:production:payments-api",
                "external::adyen.com",
                "calls",
                null,
                "Fallback"),
        ]);

    private static readonly TopologyCatalog _placed = _good with
    {
        GroupPlaces =
        [
            new TopologyGroupPlace("system", "sys-1", 24, 24, 480, 260, null),
            new TopologyGroupPlace("environment", "environment:production", 24, 24, 480, 260, "Live"),
        ],
        BlockPlaces = [new TopologyBlockPlace("system", "service:production:orders-api", "sys-1", 20, 48)],
    };

    [Fact]
    public void Problem_PlacedGroupsAndBlocks_IsNone()
    {
        Assert.Null(TopologyCatalogRules.Problem(_placed));
    }

    [Theory]
    [InlineData("unknown grouping")]
    [InlineData("group place not a number")]
    [InlineData("group smaller than a group may be")]
    [InlineData("group placed twice")]
    [InlineData("long label")]
    [InlineData("block place bad id")]
    [InlineData("block placed twice")]
    [InlineData("block place not a number")]
    public void Problem_BadPlaces_SaysWhy(string bad)
    {
        var group = _placed.GroupPlaces![0];
        var block = _placed.BlockPlaces![0];
        var catalog = bad switch
        {
            "unknown grouping" => _placed with { GroupPlaces = [group with { Grouping = "team" }] },
            "group place not a number" => _placed with { GroupPlaces = [group with { X = double.PositiveInfinity }] },
            "group smaller than a group may be" => _placed with { GroupPlaces = [group with { Width = 40 }] },
            "group placed twice" => _placed with { GroupPlaces = [group, group with { X = 900 }] },
            "long label" => _placed with { GroupPlaces = [group with { Label = new string('x', 101) }] },
            "block place bad id" => _placed with { BlockPlaces = [block with { Id = "orders-api" }] },
            "block placed twice" => _placed with { BlockPlaces = [block, block with { X = 300 }] },
            _ => _placed with { BlockPlaces = [block with { Y = double.NaN }] },
        };

        Assert.NotNull(TopologyCatalogRules.Problem(catalog));
    }

    [Fact]
    public void Problem_GoodCatalog_IsNone()
    {
        Assert.Null(TopologyCatalogRules.Problem(_good));
        Assert.Null(TopologyCatalogRules.Problem(TopologyCatalog.Empty));
    }

    [Fact]
    public void Problem_ACardAsLargeAsAllowed_IsNone()
    {
        var catalog = _good with
        {
            Nodes =
            [
                _good.Nodes[0] with { Size = new TopologySize(TopologyCatalogRules.MostWidth, TopologyCatalogRules.MostHeight) },
            ],
        };

        Assert.Null(TopologyCatalogRules.Problem(catalog));
    }

    [Theory]
    [InlineData("database:production:microsoft.sql_server 127.0.0.1", "database:production:microsoft.sql_server sql-01")]
    [InlineData("external::payments.internal", "service:production:payments-api")]
    [InlineData("external::pay.internal", "external::payments.internal")]
    [InlineData("service:production:orders", "service:production:orders-api")]
    public void Problem_SameAsAFittingBlock_IsNone(string id, string sameAs)
    {
        var catalog = _good with { Nodes = [new TopologyNodeSetting(id, null, null, null, false, SameAs: sameAs)] };

        Assert.Null(TopologyCatalogRules.Problem(catalog));
    }

    [Theory]
    [InlineData("open")]
    [InlineData("fixed")]
    [InlineData("fixed-new")]
    public void Problem_KnownLayout_IsNone(string layout)
    {
        Assert.Null(TopologyCatalogRules.Problem(_good with { Layout = layout }));
    }

    [Theory]
    [InlineData("empty system name")]
    [InlineData("duplicate system name")]
    [InlineData("unknown system")]
    [InlineData("edge to itself")]
    [InlineData("repeated edge")]
    [InlineData("bad kind")]
    [InlineData("bad criticality")]
    [InlineData("bad id")]
    [InlineData("long note")]
    [InlineData("same as itself")]
    [InlineData("same as a block of another kind")]
    [InlineData("same as a block that is the same as another")]
    [InlineData("same as a bad id")]
    [InlineData("smaller than a card")]
    [InlineData("larger than a card may be")]
    [InlineData("size not a number")]
    [InlineData("unknown layout")]
    public void Problem_BadCatalog_SaysWhy(string bad)
    {
        var catalog = bad switch
        {
            "empty system name" => _good with { Systems = [new TopologySystem("sys-1", " ", null)] },
            "duplicate system name" => _good with
            {
                Systems = [new TopologySystem("sys-1", "Shop", null), new TopologySystem("sys-2", "shop", null)],
            },
            "unknown system" => _good with { Nodes = [_good.Nodes[0] with { System = "sys-9" }] },
            "edge to itself" => _good with { Edges = [_good.Edges[0] with { To = _good.Edges[0].From }] },
            "repeated edge" => _good with { Edges = [_good.Edges[0], _good.Edges[0] with { Note = "again" }] },
            "bad kind" => _good with { Edges = [_good.Edges[0] with { Kind = "loves" }] },
            "bad criticality" => _good with { Nodes = [_good.Nodes[0] with { Criticality = "urgent" }] },
            "bad id" => _good with { Nodes = [_good.Nodes[0] with { Id = "orders-api" }] },
            "same as itself" => _good with { Nodes = [_good.Nodes[0] with { SameAs = _good.Nodes[0].Id }] },
            "same as a block of another kind" => _good with
            {
                Nodes = [_good.Nodes[0] with { SameAs = "database:production:microsoft.sql_server sql-01" }],
            },
            "same as a block that is the same as another" => _good with
            {
                Nodes =
                [
                    new TopologyNodeSetting("external::pay.internal", null, null, null, false, SameAs: "service:production:payments-api"),
                    new TopologyNodeSetting("service:production:payments-api", null, null, null, false, SameAs: "service:production:pay"),
                ],
            },
            "same as a bad id" => _good with { Nodes = [_good.Nodes[0] with { SameAs = "payments-api" }] },
            "smaller than a card" => _good with { Nodes = [_good.Nodes[0] with { Size = new TopologySize(100, 62) }] },
            "larger than a card may be" => _good with
            {
                Nodes = [_good.Nodes[0] with { Size = new TopologySize(TopologyCatalogRules.MostWidth + 1, 80) }],
            },
            "size not a number" => _good with
            {
                Nodes = [_good.Nodes[0] with { Size = new TopologySize(double.NaN, 80) }],
            },
            "unknown layout" => _good with { Layout = "frozen" },
            _ => _good with { Edges = [_good.Edges[0] with { Note = new string('x', 501) }] },
        };

        Assert.NotNull(TopologyCatalogRules.Problem(catalog));
    }
}
