using Veyra.Query.Topology;
using Veyra.Query.Topology.Catalog;

namespace Veyra.Query.Tests.Topology;

/// <summary>
/// Quiet blocks on the map (ADR 0074): a block seen before but not in the window stays, faded, for 7 days, and as long
/// as it keeps a place on a fixed map; every block says when it was first seen.
/// </summary>
public sealed class TopologyQuietTests
{
    private static readonly DateTimeOffset _to = new(2026, 12, 9, 10, 0, 0, TimeSpan.Zero);
    private static readonly DateTimeOffset _from = _to.AddHours(-1);

    [Fact]
    public void Add_BlockSeenInTheWindow_CarriesWhenItWasFirstSeen()
    {
        var first = _to.AddDays(-3);

        var map = TopologyQuiet.Add(
            Map("orders-api"),
            [Seen("orders-api", first, _to)],
            TopologyCatalog.Empty,
            _ => true);

        var node = Assert.Single(map.Nodes);
        Assert.Equal(first, node.FirstSeen);
        Assert.False(node.Quiet);
    }

    [Fact]
    public void Add_BlockLastSeenTwoDaysAgo_IsQuietWithNoFigures()
    {
        var map = TopologyQuiet.Add(
            Map("orders-api"),
            [Seen("orders-api", _to.AddDays(-9), _to), Seen("legacy-reports", _to.AddDays(-30), _to.AddDays(-2))],
            TopologyCatalog.Empty,
            _ => true);

        var quiet = Assert.Single(map.Nodes, node => node.Quiet);
        Assert.Equal("service:production:legacy-reports", quiet.Id);
        Assert.Equal("quiet", quiet.State);
        Assert.Equal(_to.AddDays(-2), quiet.LastSeen);
        Assert.Null(quiet.CallsPerSecond);
        Assert.Equal("Service", quiet.Label);
        Assert.Equal("services", quiet.Column);
    }

    [Fact]
    public void Add_BlockLastSeenEightDaysAgo_IsGoneFromAnOpenMap()
    {
        var map = TopologyQuiet.Add(
            Map("orders-api"),
            [Seen("legacy-reports", _to.AddDays(-30), _to.AddDays(-8))],
            TopologyCatalog.Empty,
            _ => true);

        Assert.DoesNotContain(map.Nodes, node => node.Quiet);
    }

    [Fact]
    public void Add_BlockLastSeenEightDaysAgo_WithAPlaceOnAFixedMap_StaysQuiet()
    {
        var catalog = TopologyCatalog.Empty with
        {
            Layout = "fixed",
            BlockPlaces = [new TopologyBlockPlace("system", "service:production:legacy-reports", "none", 16, 40)],
        };

        var map = TopologyQuiet.Add(
            Map("orders-api"),
            [Seen("legacy-reports", _to.AddDays(-30), _to.AddDays(-8))],
            catalog,
            _ => true);

        Assert.Contains(map.Nodes, node => node.Quiet && node.Name == "legacy-reports");
        Assert.Equal("service:production:legacy-reports", Assert.Single(map.BlockPlaces ?? []).Id);
    }

    [Fact]
    public void Add_BlockTheCallerMayNotSee_IsNotAnsweredAsQuiet()
    {
        var map = TopologyQuiet.Add(
            Map("orders-api"),
            [Seen("legacy-reports", _to.AddDays(-30), _to.AddDays(-2))],
            TopologyCatalog.Empty,
            id => !id.EndsWith("legacy-reports", StringComparison.Ordinal));

        Assert.DoesNotContain(map.Nodes, node => node.Quiet);
    }

    [Fact]
    public void Add_BlockFirstSeenAfterTheWindow_IsNotQuiet()
    {
        var map = TopologyQuiet.Add(
            Map("orders-api") with { To = _to.AddDays(-5), From = _to.AddDays(-5).AddHours(-1) },
            [Seen("inventory-api", _to.AddDays(-1), _to)],
            TopologyCatalog.Empty,
            _ => true);

        Assert.DoesNotContain(map.Nodes, node => node.Quiet);
    }

    [Fact]
    public void Add_QuietBlock_KeepsItsSystemAndRunsOnlyOnAHostTheMapKnows()
    {
        var catalog = TopologyCatalog.Empty with
        {
            Systems = [new TopologySystem("sys-1", "Billing", null)],
            Nodes = [new TopologyNodeSetting("service:production:legacy-reports", "sys-1", null, null, false)],
        };
        var seen = new[]
        {
            Seen("legacy-reports", _to.AddDays(-30), _to.AddDays(-1)) with { Host = "app-09" },
            Seen("old-api", _to.AddDays(-30), _to.AddDays(-1)) with { Host = "app-01" },
        };
        var known = Map("orders-api") with
        {
            Groups = [new TopologyGroupResponse("host:app-01", "host", "app-01", ["service:production:orders-api"])],
        };

        var map = TopologyQuiet.Add(known, seen, catalog, _ => true);

        var legacy = Assert.Single(map.Nodes, node => node.Name == "legacy-reports");
        Assert.Equal("sys-1", legacy.System);
        Assert.Null(legacy.Host);
        Assert.Equal("app-01", Assert.Single(map.Nodes, node => node.Name == "old-api").Host);
    }

    [Fact]
    public void Add_QuietBlocks_StandAfterTheSeenOnesInTheirColumn()
    {
        var map = TopologyQuiet.Add(
            Map("orders-api"),
            [Seen("b-quiet", _to.AddDays(-9), _to.AddDays(-1)), Seen("a-quiet", _to.AddDays(-9), _to.AddDays(-1))],
            TopologyCatalog.Empty,
            _ => true);

        Assert.Equal(
            ["orders-api", "a-quiet", "b-quiet"],
            map.Nodes.OrderBy(node => node.Row).Select(node => node.Name));
    }

    private static TopologyResponse Map(string service) => new(
        _from,
        _to,
        [
            new TopologyNodeResponse(
                $"service:production:{service}",
                "service",
                service,
                "production",
                null,
                "services",
                0,
                "Service",
                "ok",
                0,
                12,
                0,
                40,
                $"/services/{service}"),
        ],
        [],
        [],
        null,
        new TopologySummaryResponse(1, 1, 0, null));

    private static SeenBlock Seen(string service, DateTimeOffset first, DateTimeOffset last) => new(
        $"service:production:{service}",
        "service",
        service,
        "production",
        "services",
        null,
        "Service",
        $"/services/{service}",
        first,
        last);
}
