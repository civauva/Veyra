using Veyra.Core.Alerts;
using Veyra.Core.Topology;
using Veyra.Core.Uptime;
using Veyra.Query.Topology;
using Veyra.Query.Topology.Catalog;

namespace Veyra.Query.Tests.Topology;

/// <summary>Uptime checks on the map, when their owner chose so (ADR 0049).</summary>
public class TopologyChecksTests
{
    private static readonly DateTimeOffset _to = new(2026, 12, 1, 12, 0, 0, TimeSpan.Zero);

    private static readonly Guid _shopId = Guid.Parse("0195a000-0000-7000-8000-000000000001");

    private static CheckHealth Check(
        string name,
        UptimeState state,
        bool onMap = true,
        string kind = "http",
        string target = "https://shop.example.com",
        Guid? id = null) =>
        new(id ?? Guid.NewGuid(), "production", name, kind, target, state, _to.AddHours(-1), null, null, onMap);

    private static TopologyResponse Build(IReadOnlyList<CheckHealth> checks, TopologyCatalog? catalog = null) =>
        TopologyLayout.Build([], [], [], _to.AddHours(-1), _to, null, catalog, checks: checks);

    [Fact]
    public void Build_CheckShownOnTheMap_IsABlockThatOpensItsPage()
    {
        var map = Build([Check("Shop", UptimeState.Up, id: _shopId), Check("Blog", UptimeState.Up, onMap: false)]);

        var node = Assert.Single(map.Nodes);
        Assert.Equal(
            ("check:production:Shop", "check", "HTTP(S) check", "ok", "up", "data"),
            (node.Id, node.Kind, node.Label, node.State, node.Check, node.Column));
        Assert.Equal($"/uptime/{_shopId}", node.Href);
    }

    [Fact]
    public void Build_CheckDown_IsACriticalEvenWithoutAnAlert()
    {
        var map = Build([Check("Shop", UptimeState.Down)]);

        Assert.Equal(("critical", "down"), (map.Nodes[0].State, map.Nodes[0].Check));
    }

    [Fact]
    public void Build_WindowsService_RunsOnItsHostAndIsNamedAService()
    {
        var map = Build([Check("Spooler", UptimeState.Up, kind: "windows-service", target: "Spooler on win-01")]);

        Assert.Equal(("Windows service check", "win-01"), (map.Nodes[0].Label, map.Nodes[0].Host));
    }

    [Fact]
    public void Build_DeclaredEdgeToACheck_ConnectsItWithoutADeclaredCopy()
    {
        var catalog = TopologyCatalog.Empty with
        {
            Edges =
            [
                new TopologyDeclaredEdge(
                    "check:production:Shop",
                    "service:production:shop-api",
                    "calls",
                    null,
                    null),
            ],
        };

        var map = Build([Check("Shop", UptimeState.Up)], catalog);

        var check = map.Nodes.Single(node => node.Id == "check:production:Shop");
        Assert.False(check.Declared);
        Assert.Single(map.Edges, edge => edge.From == check.Id);
    }

    [Fact]
    public void Build_CheckDownAlert_CountsOnItsBlock()
    {
        var alert = new AlertState(
            Guid.NewGuid(),
            "uptime-down",
            "production",
            AlertSubject.Check("Shop"),
            AlertSeverity.Critical,
            600,
            600,
            0,
            TimeSpan.FromMinutes(1),
            _to.AddMinutes(-10),
            _to,
            null);

        var map = TopologyLayout.Build(
            [],
            [],
            [alert],
            _to.AddHours(-1),
            _to,
            null,
            checks: [Check("Shop", UptimeState.Down)]);

        Assert.Equal(1, map.Nodes[0].Alerts);
    }

    [Fact]
    public void Build_CheckWatchingAService_IsLinkedToItWithoutMovingItsColumn()
    {
        // The service's own requests put it on the map, in the entry column: nothing calls it.
        var shop = new CallCount("production", "shop-api", CallTargetKind.Inbound, "shop-api", 600, 0, 40);
        var check = Check("Shop", UptimeState.Up) with { Watches = new(CheckWatches.Service, "Shop-API") };

        var map = TopologyLayout.Build([shop], [], [], _to.AddHours(-1), _to, null, checks: [check]);

        var edge = Assert.Single(map.Edges);
        Assert.Equal(
            ("check:production:Shop", "service:production:shop-api", "watches", "uptime"),
            (edge.From, edge.To, edge.Kind, edge.Source));
        Assert.Equal("entry", map.Nodes.Single(node => node.Id == edge.To).Column);
    }

    [Fact]
    public void Build_CheckWatchingAServiceNotOnTheMap_HasNoLine()
    {
        var check = Check("Shop", UptimeState.Up) with { Watches = new(CheckWatches.Service, "shop-api") };

        var map = Build([check]);

        Assert.Empty(map.Edges);
        Assert.Single(map.Nodes);
    }

    [Fact]
    public void Build_CheckWatchingAHost_SitsInItsFrame()
    {
        var ping = Check("Web", UptimeState.Up, kind: "ping", target: "web-01.example.com");
        var check = ping with { Watches = new(CheckWatches.Host, "web-01") };

        var map = Build([check]);

        Assert.Equal("web-01", map.Nodes[0].Host);
    }

    [Fact]
    public void Rules_CheckId_IsAKindTheCatalogTakes()
    {
        Assert.Contains("check", TopologyCatalogRules.Kinds);
    }
}
