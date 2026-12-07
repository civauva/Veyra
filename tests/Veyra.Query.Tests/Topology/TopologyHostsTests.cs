using Veyra.Core.Alerts;
using Veyra.Core.Metrics;
using Veyra.Core.Telemetry;
using Veyra.Core.Topology;
using Veyra.Query.Topology;
using Veyra.Query.Topology.Catalog;

namespace Veyra.Query.Tests.Topology;

/// <summary>
/// Where the map's blocks run, and when a database a call reached is a server Veyra knows (ADR 0068).
/// </summary>
public sealed class TopologyHostsTests
{
    private static readonly DateTimeOffset _to = new(2026, 12, 7, 10, 0, 0, TimeSpan.Zero);
    private static readonly DateTimeOffset _from = _to.AddHours(-1);

    [Fact]
    public void Build_ServiceThatOnlyTraces_RunsOnTheHostItsSpansName()
    {
        var map = Build(
            [Inbound("orders-api", 60)],
            hosts: [Seen("orders-api", "APP-01", _to.AddMinutes(-2))]);

        Assert.Equal("APP-01", Node(map, "service:production:orders-api").Host);
        var frame = Assert.Single(map.Groups, group => group.Kind == "host");
        Assert.Equal("host:APP-01", frame.Id);
        Assert.Equal(["service:production:orders-api"], frame.NodeIds);
    }

    [Fact]
    public void Build_ServiceSeenOnTwoHosts_RunsWhereItsSpansWereSeenLast_BeforeItsMetricsHost()
    {
        var blocks = new[] { Block(new TelemetryBlock(AlertBlockKind.Service, "orders-api"), "app-00") };

        var map = Build(
            [Inbound("orders-api", 60)],
            blocks,
            hosts:
            [
                Seen("orders-api", "app-01", _to.AddMinutes(-30)),
                Seen("orders-api", "app-02", _to.AddMinutes(-1)),
            ]);

        Assert.Equal("app-02", Node(map, "service:production:orders-api").Host);
    }

    [Fact]
    public void Build_ServiceSpansOfAnotherEnvironment_DoNotPlaceIt()
    {
        var map = Build(
            [Inbound("orders-api", 60)],
            hosts: [new ServiceHost("staging", "orders-api", "app-09", _to)]);

        Assert.Null(Node(map, "service:production:orders-api").Host);
    }

    [Fact]
    public void Build_ShortAndFullHostNames_AreOneFrame_NamedAsTheHostThatSendsMetrics()
    {
        var blocks = new[]
        {
            Block(new TelemetryBlock(AlertBlockKind.Host, "APP-01"), "APP-01"),
            Block(new TelemetryBlock(AlertBlockKind.Service, "payments-api"), "app-01.corp.local"),
        };

        var map = Build(
            [Inbound("orders-api", 60), Inbound("payments-api", 60)],
            blocks,
            hosts: [Seen("orders-api", "app-01", _to)]);

        var frame = Assert.Single(map.Groups, group => group.Kind == "host");
        Assert.Equal("APP-01", frame.Name);
        Assert.Equal(["service:production:orders-api", "service:production:payments-api"], frame.NodeIds);
        Assert.All(
            map.Nodes.Where(node => node.Kind == "service"),
            node => Assert.Equal("APP-01", node.Host));
    }

    [Fact]
    public void Build_TwoMachinesSharingAFirstLabel_StayTwoFrames()
    {
        var map = Build(
            [Inbound("orders-api", 60), Inbound("payments-api", 60)],
            hosts: [Seen("orders-api", "web.prod", _to), Seen("payments-api", "web.test", _to)]);

        Assert.Equal(
            ["web.prod", "web.test"],
            map.Groups.Where(group => group.Kind == "host").Select(group => group.Name));
    }

    [Fact]
    public void Build_BlockDeclaredToRunOnAHost_IsFramedOnIt()
    {
        var catalog = new TopologyCatalog(
            [],
            [],
            [new TopologyDeclaredEdge("service:production:orders-api", "host::app-07", "runs-on", "normal", null)]);

        var map = Build([Inbound("orders-api", 60)], catalog: catalog);

        Assert.Equal("app-07", Node(map, "service:production:orders-api").Host);
        Assert.Contains(
            map.Groups,
            group => group.Name == "app-07" && group.NodeIds.Contains("service:production:orders-api"));
    }

    [Fact]
    public void Build_DatabaseReachedAsLocalhost_RunsOnTheCallersHost()
    {
        var map = Build(
            [Inbound("orders-api", 60), Call("orders-api", "microsoft.sql_server localhost", 60)],
            hosts: [Seen("orders-api", "app-01", _to)]);

        var database = Assert.Single(map.Nodes, node => node.Kind == "database");
        Assert.Equal("app-01", database.Host);
    }

    [Fact]
    public void Build_DatabaseOnlyCalled_RunsOnAKnownHostItsAddressNames()
    {
        var blocks = new[] { Block(new TelemetryBlock(AlertBlockKind.Host, "DB-01"), "DB-01") };

        var map = Build(
            [Inbound("orders-api", 60), Call("orders-api", "postgresql db-01.corp.local", 60)],
            blocks);

        Assert.Equal("DB-01", Assert.Single(map.Nodes, node => node.Kind == "database").Host);
    }

    [Fact]
    public void Build_DatabaseOnlyCalled_AtAnUnknownHost_IsNotFramed()
    {
        var map = Build([Inbound("orders-api", 60), Call("orders-api", "postgresql db-09.corp.local", 60)]);

        Assert.Null(Assert.Single(map.Nodes, node => node.Kind == "database").Host);
    }

    [Fact]
    public void Build_CallToTheAddressOfASettingsServer_JoinsItsBlock_OnTheMachineItsAddressNames()
    {
        var blocks = new[] { Block(TelemetryBlock.Database("microsoft.sql_server", "sql-prod-01"), null) };
        var reads = new[] { Read("sql-prod-01", "tcp:sqlhost.corp.local,1433", agentHost: "monitor-01") };

        var map = Build(
            [Inbound("orders-api", 60), Call("orders-api", "mssql sqlhost.corp.local", 60)],
            blocks,
            reads: reads);

        var database = Assert.Single(map.Nodes, node => node.Kind == "database");
        Assert.Equal("database:production:microsoft.sql_server sql-prod-01", database.Id);
        Assert.Equal("sqlhost", database.Host);
        Assert.Contains(map.Edges, edge => edge.From == "service:production:orders-api" && edge.To == database.Id);
    }

    [Fact]
    public void Build_SettingsServerWithoutMetricsYet_StillJoinsTheCallsToIt()
    {
        var reads = new[] { Read("sql-prod-01", "sqlhost") };

        var map = Build(
            [Inbound("orders-api", 60), Call("orders-api", "microsoft.sql_server sqlhost", 60)],
            reads: reads);

        var database = Assert.Single(map.Nodes, node => node.Kind == "database");
        Assert.Equal("database:production:microsoft.sql_server sql-prod-01", database.Id);
        Assert.Single(map.Edges, edge => edge.Kind == "reads" && edge.To == database.Id);
    }

    [Fact]
    public void Build_LocalSettingsServer_IsTheLocalDatabaseOfItsAgentsMachine()
    {
        var reads = new[] { Read("sql-local", ".", agentHost: "SQLBOX") };

        var map = Build(
            [Inbound("orders-api", 60), Call("orders-api", "microsoft.sql_server localhost", 60)],
            reads: reads,
            hosts: [Seen("orders-api", "sqlbox", _to)]);

        var database = Assert.Single(map.Nodes, node => node.Kind == "database");
        Assert.Equal("database:production:microsoft.sql_server sql-local", database.Id);
        Assert.Equal("SQLBOX", database.Host);
        Assert.Equal("SQLBOX", Node(map, "service:production:orders-api").Host);
    }

    [Fact]
    public void Build_LocalDatabaseOfAnotherMachine_IsNotTheLocalSettingsServer()
    {
        var reads = new[] { Read("sql-local", "localhost", agentHost: "SQLBOX") };

        var map = Build(
            [Inbound("orders-api", 60), Call("orders-api", "microsoft.sql_server localhost", 60)],
            reads: reads,
            hosts: [Seen("orders-api", "app-01", _to)]);

        Assert.Equal(2, map.Nodes.Count(node => node.Kind == "database"));
    }

    [Fact]
    public void Build_DatabaseOfAnotherEngine_IsNotJoined()
    {
        var blocks = new[] { Block(TelemetryBlock.Database("microsoft.sql_server", "db01"), "db01") };

        var map = Build([Inbound("orders-api", 60), Call("orders-api", "postgresql db01", 60)], blocks);

        Assert.Equal(2, map.Nodes.Count(node => node.Kind == "database"));
    }

    [Fact]
    public void Build_IpAddresses_JoinOnlyTheSameAddress()
    {
        var blocks = new[] { Block(TelemetryBlock.Database("microsoft.sql_server", "10.9.9.9"), null) };

        var map = Build(
            [Inbound("orders-api", 60), Call("orders-api", "mssql 10.0.0.5", 60), Call("api", "mssql 10.9.9.9", 6)],
            blocks);

        var joined = map.Nodes.Single(node => node.Id == "database:production:microsoft.sql_server 10.9.9.9");
        Assert.Contains(map.Edges, edge => edge.From == "service:production:api" && edge.To == joined.Id);
        Assert.DoesNotContain(map.Edges, edge => edge.From == "service:production:orders-api" && edge.To == joined.Id);
    }

    [Theory]
    [InlineData(@"mssql sqlhost\shop", true)]
    [InlineData(@"mssql sqlhost\other", false)]
    [InlineData("mssql sqlhost", true)]
    public void Build_NamedInstances_JoinOnlyTheSameInstance(string target, bool joins)
    {
        var reads = new[] { Read("sql-shop", "sqlhost", instance: "SHOP") };

        var map = Build([Inbound("orders-api", 60), Call("orders-api", target, 60)], reads: reads);

        Assert.Equal(
            joins,
            map.Edges.Any(edge => edge.From == "service:production:orders-api"
                && edge.To == "database:production:microsoft.sql_server sql-shop"));
    }

    [Fact]
    public void Build_TwoServersOneByNameOneByAddress_TheNameWins()
    {
        var blocks = new[]
        {
            Block(TelemetryBlock.Database("microsoft.sql_server", "alpha"), null),
            Block(TelemetryBlock.Database("microsoft.sql_server", "sqlhost"), null),
        };
        var reads = new[] { Read("alpha", "sqlhost") };

        var map = Build([Inbound("orders-api", 60), Call("orders-api", "mssql sqlhost", 60)], blocks, reads: reads);

        Assert.Contains(map.Edges, edge => edge.To == "database:production:microsoft.sql_server sqlhost");
        Assert.DoesNotContain(
            map.Edges,
            edge => edge.Kind != "reads" && edge.To == "database:production:microsoft.sql_server alpha");
    }

    private static TopologyResponse Build(
        IReadOnlyList<CallCount> calls,
        IReadOnlyList<MetricBlockSeen>? blocks = null,
        TopologyCatalog? catalog = null,
        IReadOnlyList<AgentRead>? reads = null,
        IReadOnlyList<ServiceHost>? hosts = null) =>
        TopologyLayout.Build(
            calls,
            blocks ?? [],
            [],
            _from,
            _to,
            null,
            catalog,
            reads,
            hosts: hosts);

    private static TopologyNodeResponse Node(TopologyResponse map, string id) =>
        map.Nodes.Single(node => node.Id == id);

    private static CallCount Inbound(string service, long calls) =>
        new("production", service, CallTargetKind.Inbound, "", calls, 0, 120);

    private static CallCount Call(string service, string target, long calls) =>
        new("production", service, CallTargetKind.Database, target, calls, 0, 50);

    private static ServiceHost Seen(string service, string host, DateTimeOffset at) =>
        new("production", service, host, at);

    private static AgentRead Read(string name, string address, string? agentHost = null, string? instance = null) =>
        new("Office", agentHost, "microsoft.sql_server", name, "production", address, instance);

    private static MetricBlockSeen Block(TelemetryBlock block, string? host) =>
        new(block, "production", host, host is null ? [] : [host], 1, new Dictionary<string, string>(), _from, _to);
}
