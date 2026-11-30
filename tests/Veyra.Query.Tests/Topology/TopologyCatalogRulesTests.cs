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

    [Fact]
    public void Problem_GoodCatalog_IsNone()
    {
        Assert.Null(TopologyCatalogRules.Problem(_good));
        Assert.Null(TopologyCatalogRules.Problem(TopologyCatalog.Empty));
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
            _ => _good with { Edges = [_good.Edges[0] with { Note = new string('x', 501) }] },
        };

        Assert.NotNull(TopologyCatalogRules.Problem(catalog));
    }
}
