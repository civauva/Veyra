using Veyra.Query.Topology.Maps;

namespace Veyra.Query.Tests.Topology.Maps;

public class TopologyMapHiddenTests
{
    private const string _orders = "service:production:orders-api";
    private const string _payroll = "service:hr:payroll";

    private static readonly TopologyMapDocument _stored = new(
        "m1",
        "Platform",
        [],
        [
            new TopologyMapBlock("orders", "orders-api", "service", _orders, null, 0, 0),
            new TopologyMapBlock("payroll", "payroll", "service", _payroll, null, 200, 0, "critical", "Pays people"),
        ],
        [
            new TopologyMapLine("l1", "orders", "payroll", "calls", null, "Nightly export"),
        ],
        Version: 4);

    private static bool Sees(string link) => link != _payroll;

    [Fact]
    public void Hide_BlockThePersonMayNotSee_LosesItsNameLinkNoteAndItsLinesNotes()
    {
        var shown = TopologyMapHidden.Hide(_stored, Sees);

        var payroll = shown.Blocks.Single(block => block.Id == "payroll");
        Assert.Equal((TopologyMapLive.Unseen, null, null, "other", null), (payroll.Name, payroll.Link, payroll.Note, payroll.Kind, payroll.Criticality));
        Assert.Equal((200d, 0d), (payroll.X, payroll.Y));
        Assert.Null(shown.Lines.Single().Note);
        Assert.Equal(_orders, shown.Blocks.Single(block => block.Id == "orders").Link);
    }

    [Fact]
    public void Keep_SaveOfTheHiddenCopy_KeepsWhatThePersonCouldNotSeeAndTheirMoves()
    {
        var sent = TopologyMapHidden.Hide(_stored, Sees);
        sent = sent with
        {
            Blocks = [.. sent.Blocks.Select(block => block.Id == "payroll" ? block with { X = 400, Name = "renamed" } : block)],
        };

        var kept = TopologyMapHidden.Keep(sent, _stored, Sees);

        var payroll = kept.Blocks.Single(block => block.Id == "payroll");
        Assert.Equal(("payroll", _payroll, "Pays people", "service", "critical", 400d), (payroll.Name, payroll.Link, payroll.Note, payroll.Kind, payroll.Criticality, payroll.X));
        Assert.Equal("Nightly export", kept.Lines.Single().Note);
    }

    [Fact]
    public void Keep_HiddenBlockAndItsLineLeftOut_AreKept()
    {
        var sent = _stored with { Blocks = [_stored.Blocks[0]], Lines = [] };

        var kept = TopologyMapHidden.Keep(sent, _stored, Sees);

        Assert.Contains(kept.Blocks, block => block.Link == _payroll);
        Assert.Single(kept.Lines);
    }

    [Fact]
    public void Keep_PersonWhoSeesEverything_SavesAsSent()
    {
        var sent = _stored with { Blocks = [_stored.Blocks[0]], Lines = [] };

        Assert.Same(sent, TopologyMapHidden.Keep(sent, _stored, _ => true));
    }
}
