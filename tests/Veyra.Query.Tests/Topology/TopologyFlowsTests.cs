using Veyra.Core.Security;
using Veyra.Core.Topology;
using Veyra.Query.Topology;
using Veyra.Query.Topology.Catalog;

namespace Veyra.Query.Tests.Topology;

/// <summary>
/// A line of the map opened: what it stands for, its steps, and its calls as a person may see them (ADR 0069).
/// </summary>
public sealed class TopologyFlowsTests
{
    private static readonly DateTimeOffset _to = new(2026, 12, 8, 10, 0, 0, TimeSpan.Zero);

    private static readonly CallSample _statement = new(
        _to, "t1", "s1", 40, true, "SELECT * FROM orders WHERE id = 7", false, "/orders", "error", "deadlock victim");

    [Fact]
    public void Build_TwoTargetsJoinedIntoOneBlock_TheLineStandsForBoth()
    {
        var flows = new Dictionary<string, IReadOnlyList<CallKey>>(StringComparer.Ordinal);
        var catalog = TopologyCatalog.Empty with
        {
            Nodes =
            [
                new TopologyNodeSetting("external::127.0.0.1", null, null, null, false, SameAs: "external::db.local"),
            ],
        };

        var map = TopologyLayout.Build(
            [Call("127.0.0.1"), Call("db.local")],
            [],
            [],
            _to.AddHours(-1),
            _to,
            null,
            catalog,
            flows: flows);

        var line = Assert.Single(map.Edges);
        Assert.Equal(
            ["127.0.0.1", "db.local"],
            flows[line.Id].Select(key => key.Target).Order(StringComparer.Ordinal));
    }

    [Theory]
    [InlineData(60, 1)]
    [InlineData(120, 1)]
    [InlineData(24 * 60, 12)]
    [InlineData(7 * 24 * 60, 84)]
    public void StepFor_Window_HasAtMost120WholeMinuteSteps(int minutes, int stepMinutes)
    {
        Assert.Equal(TimeSpan.FromMinutes(stepMinutes), TopologyFlows.StepFor(TimeSpan.FromMinutes(minutes)));
    }

    [Fact]
    public void Calls_TeamsHideSqlTextAndRequestDetails_HideTheStatementAndWhy()
    {
        var hidden = CallerAccess.Everything with { IsAdmin = false, ShowSqlText = false, ShowRequestDetails = false };
        var summarized = _statement with { Name = "SELECT orders", Summarized = true };

        var call = Assert.Single(TopologyFlows.Calls([_statement], database: true, hidden));
        var named = Assert.Single(TopologyFlows.Calls([summarized], database: true, hidden));
        var shown = Assert.Single(TopologyFlows.Calls([_statement], database: true, CallerAccess.Everything));

        Assert.Equal((SensitiveData.Hidden, null), (call.Name, call.Message));
        Assert.Equal("SELECT orders", named.Name);
        Assert.Equal((_statement.Name, "deadlock victim"), (shown.Name, shown.Message));
        Assert.Equal("/orders", call.Route);
    }

    private static CallCount Call(string target) =>
        new("production", "orders-api", CallTargetKind.Http, target, 60, 0, 50);
}
