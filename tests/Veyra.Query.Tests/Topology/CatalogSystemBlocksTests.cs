using Veyra.Query.Topology.Catalog;

namespace Veyra.Query.Tests.Topology;

/// <summary>A team that lists a system sees the blocks the catalog puts in it (ADR 0047).</summary>
public class CatalogSystemBlocksTests
{
    [Fact]
    public void Group_Catalog_EachSystemsBlocks()
    {
        var catalog = new TopologyCatalog(
            [new TopologySystem("shop", "Shop", null), new TopologySystem("empty", "Empty", null)],
            [
                new TopologyNodeSetting("service:production:checkout", "shop", null, null, false),
                new TopologyNodeSetting("database:production:postgresql pg-01", "shop", null, null, false),
                new TopologyNodeSetting("service:production:billing", null, "critical", null, false),
            ],
            []);

        var systems = CatalogSystemBlocks.Group(catalog);

        Assert.Equal(
            ["database:production:postgresql pg-01", "service:production:checkout"],
            systems["shop"].Order(StringComparer.Ordinal));
        Assert.Empty(systems["empty"]);
        Assert.False(systems.ContainsKey("gone"));
    }
}
