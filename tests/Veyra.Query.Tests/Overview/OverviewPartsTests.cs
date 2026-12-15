using Veyra.Query.Overview;

namespace Veyra.Query.Tests.Overview;

/// <summary>The parts of the Overview's one read that a board's tiles name (ADR 0046, ADR 0082).</summary>
public class OverviewPartsTests
{
    [Fact]
    public void TryParse_NeedsYou_BuildsOnlyWhatNeedsYou()
    {
        var unknown = OverviewParts.TryParse(OverviewParts.NeedsYouTile, out var parts);

        Assert.Null(unknown);
        Assert.True(parts.NeedsYou);
        Assert.False(parts.Services || parts.Hosts || parts.DatabaseList || parts.Jobs || parts.Figures);
    }

    [Fact]
    public void TryParse_TheThreeListsWithoutNeedsYou_LeavesItOut()
    {
        OverviewParts.TryParse("databases,applications,infrastructure", out var parts);

        Assert.False(parts.NeedsYou);
        Assert.True(parts.Applications && parts.Infrastructure && parts.Databases);
    }

    [Fact]
    public void TryParse_NoTiles_BuildsEveryPartWithWhatNeedsYou()
    {
        OverviewParts.TryParse(null, out var parts);

        Assert.True(parts.NeedsYou);
    }
}
