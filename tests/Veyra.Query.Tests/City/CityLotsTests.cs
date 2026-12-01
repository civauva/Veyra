using Veyra.Query.City;

namespace Veyra.Query.Tests.City;

/// <summary>Each block's lot in the city, kept so the city never moves (ADR 0052).</summary>
public class CityLotsTests
{
    private static readonly DateTimeOffset _now = new(2026, 12, 1, 10, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Assign_NewBlocks_TakeTheFirstFreeLotsOfTheirDistrict()
    {
        var existing = new[] { Lot("service:production:b", "sys-1", 1) };

        var lots = CityLots.Assign(
            existing,
            [
                Seen("service:production:a", "sys-1"),
                Seen("service:production:b", "sys-1"),
                Seen("service:production:c", "sys-1"),
            ],
            _now);

        Assert.Equal(
            [("service:production:a", 0), ("service:production:b", 1), ("service:production:c", 2)],
            lots.Select(lot => (lot.NodeId, lot.Lot)));
        Assert.All(lots, lot => Assert.Equal(_now, lot.SeenAt));
    }

    [Fact]
    public void Assign_KnownBlock_KeepsItsLotWhenAnotherArrivesBeforeIt()
    {
        var existing = new[] { Lot("service:production:m", "sys-1", 0) };

        var lots = CityLots.Assign(
            existing,
            [Seen("service:production:a", "sys-1"), Seen("service:production:m", "sys-1")],
            _now);

        Assert.Equal(0, lots.Single(lot => lot.NodeId == "service:production:m").Lot);
        Assert.Equal(1, lots.Single(lot => lot.NodeId == "service:production:a").Lot);
    }

    [Fact]
    public void Assign_BlockMovedToAnotherDistrict_TakesALotThereAndFreesItsOldOne()
    {
        var existing = new[] { Lot("service:production:a", "sys-1", 0), Lot("service:production:b", "sys-2", 0) };

        var lots = CityLots.Assign(existing, [Seen("service:production:a", "sys-2")], _now);

        var moved = lots.Single(lot => lot.NodeId == "service:production:a");
        Assert.Equal(("sys-2", 1), (moved.District, moved.Lot));
        Assert.DoesNotContain(lots, lot => lot.District == "sys-1");
    }

    [Fact]
    public void Assign_BlockUnseen_StaysForSevenDaysThenItsLotIsFreed()
    {
        var existing = new[]
        {
            Lot("service:production:recent", "sys-1", 0, _now.AddDays(-6)),
            Lot("service:production:gone", "sys-1", 1, _now.AddDays(-8)),
            Lot("service:production:pinned", "sys-1", 2, _now.AddDays(-30), pinned: true),
        };

        var lots = CityLots.Assign(existing, [Seen("service:production:new", "sys-1")], _now);

        Assert.Equal(
            [
                ("service:production:recent", 0, _now.AddDays(-6)),
                ("service:production:new", 1, _now),
                ("service:production:pinned", 2, _now.AddDays(-30)),
            ],
            lots.Select(lot => (lot.NodeId, lot.Lot, lot.SeenAt)));
    }

    [Fact]
    public void Assign_PinnedInTheCatalog_KeepsItsLotForGood_AndUnpinnedItIsFreedAgain()
    {
        var old = _now.AddDays(-30);
        var existing = new[]
        {
            Lot("service:production:kept", "sys-1", 0, old),
            Lot("service:production:let-go", "sys-1", 1, old, pinned: true),
        };

        var lots = CityLots.Assign(
            existing,
            [Seen("service:production:seen", "sys-1")],
            _now,
            new HashSet<string> { "service:production:kept", "service:production:seen" });

        Assert.Equal(
            [("service:production:kept", 0, true), ("service:production:seen", 1, true)],
            lots.Select(lot => (lot.NodeId, lot.Lot, lot.Pinned)));
    }

    private static CityLot Lot(string id, string district, int lot, DateTimeOffset? seen = null, bool pinned = false) =>
        new(id, district, lot, id.Split(':')[2], id.Split(':')[0], "production", seen ?? _now.AddHours(-1), pinned);

    private static CityPlacement Seen(string id, string district) =>
        new(id, district, id.Split(':')[2], id.Split(':')[0], "production");
}
