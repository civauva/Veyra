using Veyra.Query.Topology;
using Veyra.Query.Topology.Catalog;

namespace Veyra.Query.Tests.Topology;

/// <summary>
/// The dependency map is observed only (ADR 0078): of the catalog it keeps the systems blocks are grouped by, the
/// blocks hidden, and the blocks that are the same as another; what was drawn by hand lives on the topology maps.
/// </summary>
public sealed class ObservedCatalogTests
{
    private static readonly TopologyCatalog _kept = new(
        [new TopologySystem("sys-1", "Shop", "critical")],
        [
            new TopologyNodeSetting(
                "service:production:orders-api",
                "sys-1",
                "critical",
                new TopologyPoint(400, 120),
                Hidden: false,
                CityPinned: true,
                Size: new TopologySize(220, 80)),
            new TopologyNodeSetting("service:production:old-api", null, null, null, Hidden: true),
            new TopologyNodeSetting(
                "database:production:postgresql 127.0.0.1",
                null,
                null,
                null,
                Hidden: false,
                SameAs: "database:production:postgresql pg-01"),
        ],
        [new TopologyDeclaredEdge("service:production:orders-api", "external::adyen.com", "calls", "critical", "Fallback")],
        Version: 4,
        GroupPlaces: [new TopologyGroupPlace("system", "sys-1", 0, 0, 400, 300, null)],
        BlockPlaces: [new TopologyBlockPlace("system", "service:production:orders-api", "sys-1", 20, 40)],
        Layout: TopologyLayouts.Fixed);

    [Fact]
    public void Of_KeptCatalog_KeepsSystemsHiddenAndSameBlocks()
    {
        var observed = ObservedCatalog.Of(_kept);

        Assert.Equal(("sys-1", "Shop"), (observed.Systems[0].Id, observed.Systems[0].Name));
        Assert.Equal("sys-1", observed.Nodes[0].System);
        Assert.True(observed.Nodes[1].Hidden);
        Assert.Equal("database:production:postgresql pg-01", observed.Nodes[2].SameAs);
        Assert.Equal(4, observed.Version);
    }

    [Fact]
    public void Of_KeptCatalog_DropsWhatWasDrawnByHand()
    {
        var observed = ObservedCatalog.Of(_kept);

        Assert.Empty(observed.Edges);
        Assert.Null(observed.Systems[0].Criticality);
        Assert.Equal(
            (null, null, null),
            (observed.Nodes[0].Criticality, observed.Nodes[0].Pinned, observed.Nodes[0].Size));
        Assert.Null(observed.GroupPlaces);
        Assert.Null(observed.BlockPlaces);
        Assert.Equal(TopologyLayouts.Open, observed.Layout);
    }
}
