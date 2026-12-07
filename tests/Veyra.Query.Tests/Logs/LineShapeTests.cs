using Veyra.Query.Logs.Lines;

namespace Veyra.Query.Tests.Logs;

/// <summary>A message's fixed parts find the lines like it, whatever their IDs and numbers (ADR 0062).</summary>
public class LineShapeTests
{
    [Fact]
    public void Of_MessageWithIdsAndNumbers_KeepsItsThreeLongestFixedPartsInOrder()
    {
        var shape = LineShape.Of(
            "Controlling board data failed (Uid: 6804be4d-91bd-449e-9075-66430fe5db2a). Error: "
            + "ControllingBoardImportJobStep FAILED: SqlException: Die Transaktion (Prozess-ID 55) befand sich auf "
            + "Sperre Ressourcen aufgrund eines anderen Prozesses in einer Deadlocksituation.");

        Assert.Equal(
            [
                "Controlling board data failed (Uid:",
                "Error: ControllingBoardImportJobStep FAILED: SqlException: Die Transaktion (Prozess-ID",
                "befand sich auf Sperre Ressourcen aufgrund eines anderen Prozesses in einer Deadlocksituation.",
            ],
            shape);
    }

    [Fact]
    public void Of_QuotedTextAndLongHex_AreLeftOut()
    {
        var shape = LineShape.Of("User 'ada' signed in from session 9f8e7d6c5b4a39281706f5e4 after a retry");

        Assert.Equal(["User", "signed in from session", "after a retry"], shape);
    }

    [Fact]
    public void Of_OnlyTheFirstLine_IsRead()
    {
        Assert.Equal(["Payment declined"], LineShape.Of("Payment declined\n   at Shop.Pay() in Pay.cs:line 3"));
    }

    [Fact]
    public void Of_NothingFixed_IsEmpty()
    {
        Assert.Empty(LineShape.Of("4711 0.5 '42'"));
    }

    [Fact]
    public void Query_Shape_SearchesTheServiceInItsEnvironmentForEachPart()
    {
        Assert.Equal(
            "service:orders env:production \"Payment declined\" \"after a retry\"",
            LineShape.Query("orders", "production", ["Payment declined", "after a retry"]));
    }

    [Fact]
    public void Query_NamesWithSpacesAndNoEnvironment_AreQuotedAndLeftOut()
    {
        Assert.Equal(
            "service:\"order api\" \"Payment declined\"",
            LineShape.Query("order api", null, ["Payment declined"]));
    }
}
