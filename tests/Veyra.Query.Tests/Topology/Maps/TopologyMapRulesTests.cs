using Veyra.Query.Topology.Maps;

namespace Veyra.Query.Tests.Topology.Maps;

public class TopologyMapRulesTests
{
    private static readonly TopologyMapDocument _good = new(
        "m1",
        "Production platform",
        [new TopologyZone("z1", "DMZ", "network", null, 0, 0, 300, 200), new TopologyZone("z2", "Inner", "plain", "z1", 10, 40, 100, 100)],
        [
            new TopologyMapBlock("b1", "Edge firewall", "network", null, "z1", 20, 50),
            new TopologyMapBlock("b2", "orders-api", "service", "service:production:orders-api", null, 400, 50),
        ],
        [new TopologyMapLine("l1", "b1", "b2", "calls")]);

    [Fact]
    public void Problem_WholeMap_IsNull() => Assert.Null(TopologyMapRules.Problem(_good));

    [Fact]
    public void Problem_BlockWithASizeAndAPin_IsNull() =>
        Assert.Null(TopologyMapRules.Problem(_good with { Blocks = [_good.Blocks[0] with { Width = 240, Height = 120, Pinned = true }, _good.Blocks[1]] }));

    [Theory]
    [InlineData("name")]
    [InlineData("zone kind")]
    [InlineData("zone parent loop")]
    [InlineData("block twice")]
    [InlineData("link twice")]
    [InlineData("block zone")]
    [InlineData("line end")]
    [InlineData("line kind")]
    [InlineData("criticality")]
    [InlineData("size")]
    [InlineData("block too small")]
    [InlineData("block too big")]
    [InlineData("block size not finite")]
    public void Problem_BrokenMap_SaysWhatIsWrong(string broken)
    {
        var map = broken switch
        {
            "name" => _good with { Name = " " },
            "zone kind" => _good with { Zones = [_good.Zones[0] with { Kind = "galaxy" }] },
            "zone parent loop" => _good with { Zones = [_good.Zones[0] with { Parent = "z2" }, _good.Zones[1]] },
            "block twice" => _good with { Blocks = [.. _good.Blocks, _good.Blocks[0]] },
            "link twice" => _good with { Blocks = [.. _good.Blocks, _good.Blocks[1] with { Id = "b3" }] },
            "block zone" => _good with { Blocks = [_good.Blocks[0] with { Zone = "nowhere" }, _good.Blocks[1]] },
            "line end" => _good with { Lines = [_good.Lines[0] with { To = "gone" }] },
            "line kind" => _good with { Lines = [_good.Lines[0] with { Kind = "teleports" }] },
            "criticality" => _good with { Lines = [_good.Lines[0] with { Criticality = "urgent" }] },
            "block too small" => _good with { Blocks = [_good.Blocks[0] with { Width = 50 }, _good.Blocks[1]] },
            "block too big" => _good with { Blocks = [_good.Blocks[0] with { Height = 900 }, _good.Blocks[1]] },
            "block size not finite" => _good with { Blocks = [_good.Blocks[0] with { Width = double.NaN }, _good.Blocks[1]] },
            _ => _good with { Blocks = [.. Enumerable.Range(0, TopologyMapRules.MaxBlocks + 1).Select(index => new TopologyMapBlock($"x{index}", "x", "other", null, null, 0, 0))] },
        };

        Assert.False(string.IsNullOrEmpty(TopologyMapRules.Problem(map)));
    }
}
