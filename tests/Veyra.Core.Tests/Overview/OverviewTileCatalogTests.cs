using Veyra.Core.Overview;
using Veyra.Core.Security;

namespace Veyra.Core.Tests.Overview;

public sealed class OverviewTileCatalogTests
{
    [Fact]
    public void Check_VeyraBoard_IsAccepted()
    {
        Assert.Null(OverviewTileCatalog.Check(OverviewTileCatalog.VeyraBoard));
    }

    [Fact]
    public void Check_UnknownTile_NamesIt()
    {
        var problem = OverviewTileCatalog.Check([new OverviewTile("weather", "small")]);

        Assert.Equal("There is no tile called 'weather'.", problem);
    }

    [Fact]
    public void Check_SizeTheTileIsNotMadeFor_NamesTheSizesItOffers()
    {
        var problem = OverviewTileCatalog.Check([new OverviewTile("figures", "small")]);

        Assert.Equal("The tile 'figures' comes in full or medium, not small.", problem);
    }

    [Theory]
    [InlineData("topology")]
    [InlineData("dataFlow")]
    public void Check_MapAndFlowAtHalfOrTwoThirds_IsAccepted(string tile)
    {
        // They are fitted to their box and zoom (VEY-138), so a small environment needs no full-width tile.
        Assert.Null(OverviewTileCatalog.Check([new OverviewTile(tile, "medium")]));
        Assert.Null(OverviewTileCatalog.Check([new OverviewTile(tile, "wide")]));
    }

    [Fact]
    public void Check_SameTileTwice_IsRefused()
    {
        var problem = OverviewTileCatalog.Check(
            [new OverviewTile("activity", "small"), new OverviewTile("activity", "wide")]);

        Assert.Equal("The tile 'activity' is on the board twice.", problem);
    }

    [Fact]
    public void Check_MoreTilesThanTheMost_IsRefused()
    {
        var tiles = Enumerable.Range(0, OverviewTileCatalog.Most + 1)
            .Select(_ => new OverviewTile("needs", "small"))
            .ToList();

        var problem = OverviewTileCatalog.Check(tiles);

        Assert.Equal($"A board holds at most {OverviewTileCatalog.Most} tiles.", problem);
    }

    [Fact]
    public void Check_NoTiles_IsAccepted()
    {
        Assert.Null(OverviewTileCatalog.Check([]));
    }

    [Fact]
    public void KeepKnown_StoredBoardWithARetiredTileOrSize_LeavesThemOut()
    {
        var kept = OverviewTileCatalog.KeepKnown(
        [
            new OverviewTile("figures", "full"),
            new OverviewTile("weather", "small"),
            new OverviewTile("activity", "tiny"),
            new OverviewTile("needs", "tall"),
            new OverviewTile("needs", "small"),
        ]);

        Assert.Equal([new OverviewTile("figures", "full"), new OverviewTile("needs", "tall")], kept);
    }

    [Fact]
    public void VeyraBoard_HasEveryTileOfToday_InTheirRows()
    {
        Assert.Equal(
            [
                "figures", "needs", "activity", "ingestion", "applications", "infrastructure", "databases",
                "pipelines", "hostTrends", "collectors", "topology", "dataFlow",
            ],
            OverviewTileCatalog.VeyraBoard.Select(tile => tile.Tile));
    }

    [Fact]
    public void Opens_Admin_OpensEveryTile()
    {
        Assert.All(
            OverviewTileCatalog.Tiles,
            tile => Assert.True(OverviewTileCatalog.Opens(CallerAccess.Everything, tile.Id)));
    }

    [Fact]
    public void Opens_OverviewOnly_LeavesOutTheListsTheMapAndTheFlow()
    {
        var access = Access(simpleOnly: false, (AccessArea.Overview, AreaLevel.View));

        var open = OverviewTileCatalog.Tiles
            .Where(tile => OverviewTileCatalog.Opens(access, tile.Id))
            .Select(tile => tile.Id);

        Assert.Equal(
            ["figures", "needs", "activity", "databases", "pipelines", "ingestion", "hostTrends", "collectors"],
            open);
    }

    [Fact]
    public void Opens_KeptToSimple_LeavesOutEveryAdvancedTile()
    {
        var access = Access(
            simpleOnly: true,
            (AccessArea.Overview, AreaLevel.View),
            (AccessArea.Metrics, AreaLevel.View),
            (AccessArea.Topology, AreaLevel.View),
            (AccessArea.DataFlow, AreaLevel.View));

        var open = OverviewTileCatalog.Tiles
            .Where(tile => OverviewTileCatalog.Opens(access, tile.Id))
            .Select(tile => tile.Id);

        Assert.Equal(
            ["figures", "needs", "activity", "applications", "infrastructure", "databases", "pipelines"],
            open);
    }

    [Fact]
    public void Opens_UptimeTile_NeedsTheUptimeArea()
    {
        var without = Access(simpleOnly: true, (AccessArea.Overview, AreaLevel.View));
        var with = Access(simpleOnly: true, (AccessArea.Overview, AreaLevel.View), (AccessArea.Uptime, AreaLevel.View));

        Assert.False(OverviewTileCatalog.Opens(without, OverviewTileCatalog.Uptime));
        Assert.True(OverviewTileCatalog.Opens(with, OverviewTileCatalog.Uptime));
    }

    [Fact]
    public void Opens_UnknownTile_IsClosed()
    {
        Assert.False(OverviewTileCatalog.Opens(CallerAccess.Everything, "weather"));
    }

    [Fact]
    public void Tiles_EveryTile_OffersItsFirstSizeFirst()
    {
        Assert.All(OverviewTileCatalog.Tiles, tile => Assert.NotEmpty(tile.Sizes));
        Assert.Equal(
            OverviewTileCatalog.Tiles.Count,
            OverviewTileCatalog.Tiles.Select(tile => tile.Id).Distinct(StringComparer.Ordinal).Count());
    }

    private static CallerAccess Access(bool simpleOnly, params (AccessArea Area, AreaLevel Level)[] levels) => new(
        IsAdmin: false,
        levels.ToDictionary(level => level.Area, level => level.Level),
        simpleOnly,
        ShowSqlText: false,
        ShowLogBodies: false,
        ShowRequestDetails: false,
        Environments: null,
        Blocks: null,
        Teams: []);
}
