using Veyra.Core.Alerts;
using Veyra.Core.Metrics;
using Veyra.Core.Telemetry;
using Veyra.Core.Topology;
using Veyra.Query.Topology;
using Veyra.Query.Topology.Catalog;

namespace Veyra.Query.Tests.Topology;

/// <summary>
/// A group on the map, a system or an environment, selected as a focus: its blocks, what breaks, and what may be the
/// cause; and a host group's own criticality (VEY-211).
/// </summary>
public sealed class TopologyGroupFocusTests
{
    private static readonly DateTimeOffset _to = new(2026, 12, 8, 10, 0, 0, TimeSpan.Zero);
    private static readonly DateTimeOffset _from = _to.AddHours(-1);

    private static readonly CallCount[] _calls =
    [
        Inbound("web-shop"),
        Call("web-shop", "orders-api"),
        Call("orders-api", "payments-api"),
        Call("payments-api", "ledger-api"),
    ];

    [Fact]
    public void Build_FocusOnSystem_MembersAreItsBlocks_WithBlastRadiusAndSuspects()
    {
        var catalog = new TopologyCatalog(
            [new TopologySystem("sys-checkout", "Checkout", "high")],
            [
                Setting("service:production:orders-api", "sys-checkout"),
                Setting("service:production:payments-api", "sys-checkout"),
            ],
            []);

        var map = Build("sys-checkout", catalog);

        var focus = Assert.IsType<TopologyFocusResponse>(map.Focus);
        Assert.Equal("sys-checkout", focus.Node);
        Assert.Equal(["service:production:orders-api", "service:production:payments-api"], focus.Members);
        Assert.Equal(["service:production:web-shop"], focus.BlastRadius);
        Assert.Equal(["service:production:ledger-api"], focus.Suspects);
    }

    [Fact]
    public void Build_FocusOnEnvironment_MembersAreItsBlocks()
    {
        var calls = _calls.Append(new CallCount("staging", "orders-api", CallTargetKind.Inbound, "", 10, 0, 120));

        var map = Build("environment:staging", calls: [.. calls]);

        var focus = Assert.IsType<TopologyFocusResponse>(map.Focus);
        Assert.Equal(["service:staging:orders-api"], focus.Members);
        Assert.Empty(focus.BlastRadius);
    }

    [Fact]
    public void Build_FocusOnUnknownSystem_HasNoFocus()
    {
        var map = Build("sys-missing");

        Assert.Null(map.Focus);
    }

    [Fact]
    public void Build_HostWithCriticalitySetting_GroupCarriesIt()
    {
        var blocks = new[]
        {
            new MetricBlockSeen(
                new TelemetryBlock(AlertBlockKind.Service, "orders-api"),
                "production",
                "APP-01",
                ["APP-01"],
                1,
                new Dictionary<string, string>(),
                _from,
                _to),
        };
        var catalog = new TopologyCatalog(
            [],
            [new TopologyNodeSetting("host::app-01", null, "critical", null, false)],
            []);

        var map = TopologyLayout.Build(_calls, blocks, [], _from, _to, null, catalog);

        var host = Assert.Single(map.Groups, group => group.Kind == "host");
        Assert.Equal("critical", host.Criticality);
    }

    private static TopologyResponse Build(string focus, TopologyCatalog? catalog = null, CallCount[]? calls = null) =>
        TopologyLayout.Build(calls ?? _calls, [], [], _from, _to, focus, catalog);

    private static TopologyNodeSetting Setting(string id, string system) =>
        new(id, system, null, null, false);

    private static CallCount Inbound(string service) =>
        new("production", service, CallTargetKind.Inbound, "", 60, 0, 120);

    private static CallCount Call(string service, string target) =>
        new("production", service, CallTargetKind.Service, target, 60, 0, 50);
}
