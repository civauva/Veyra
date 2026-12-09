using Veyra.Query.Topology.Catalog;

namespace Veyra.Query.Tests.Topology;

/// <summary>What a save of the topology catalog says it changed, for its audit record (ADR 0046, ADR 0074).</summary>
public sealed class TopologyCatalogChangesTests
{
    [Fact]
    public void Describe_LayoutChanged_SaysWhichLayout()
    {
        var after = TopologyCatalog.Empty with { Layout = "fixed-new" };

        Assert.Equal(
            "Set the map's layout to fixed, new allowed.",
            TopologyCatalogChanges.Describe(TopologyCatalog.Empty, after));
    }

    [Fact]
    public void Describe_LayoutUnchanged_SaysNothingOfIt()
    {
        Assert.Equal(
            "Saved the topology catalog unchanged.",
            TopologyCatalogChanges.Describe(TopologyCatalog.Empty, TopologyCatalog.Empty));
    }
}
