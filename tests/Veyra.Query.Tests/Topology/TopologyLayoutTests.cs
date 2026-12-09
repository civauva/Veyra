using Veyra.Core.Alerts;
using Veyra.Core.Metrics;
using Veyra.Core.Telemetry;
using Veyra.Core.Topology;
using Veyra.Query.Topology;
using Veyra.Query.Topology.Catalog;

namespace Veyra.Query.Tests.Topology;

/// <summary>The map built from the counted calls, the blocks, and the open alerts (VEY-125, ADR 0043).</summary>
public class TopologyLayoutTests
{
    private static readonly DateTimeOffset _to = new(2026, 11, 30, 10, 0, 0, TimeSpan.Zero);
    private static readonly DateTimeOffset _from = _to.AddHours(-1);

    // A shop: the browser calls the storefront and orders-api; orders-api calls payments-api, orders-db, and Stripe.
    private static readonly CallCount[] _shop =
    [
        Inbound("storefront", 3600),
        Inbound("orders-api", 7200, errors: 300),
        Inbound("payments-api", 720),
        Call("storefront", CallTargetKind.Http, "orders-api", 1800),
        Call("orders-api", CallTargetKind.Service, "payments-api", 720, errors: 15),
        Call("orders-api", CallTargetKind.Database, "postgresql pg-01", 36000, errors: 1800),
        Call("payments-api", CallTargetKind.Http, "api.stripe.com", 720),
    ];

    [Fact]
    public void Build_Calls_BecomeNodesAndEdgesInColumns()
    {
        var map = Build(_shop);

        Assert.Equal(
            ["service:production:storefront"],
            map.Nodes.Where(node => node.Column == "entry").Select(node => node.Id));
        Assert.Equal(
            ["service:production:orders-api", "service:production:payments-api"],
            map.Nodes.Where(node => node.Column == "services").Select(node => node.Id));
        Assert.Equal(
            ["database:production:postgresql pg-01", "external::api.stripe.com"],
            map.Nodes.Where(node => node.Column == "data").Select(node => node.Id));

        var toDb = Assert.Single(map.Edges, edge => edge.To.StartsWith("database:", StringComparison.Ordinal));
        Assert.Equal((10d, 0.05, "failing"), (toDb.CallsPerSecond, toDb.ErrorRatio, toDb.Health));
        Assert.Equal(
            "degraded",
            map.Edges.Single(edge => edge.To == "service:production:payments-api").Health);
    }

    [Fact]
    public void Build_HttpCallToAKnownServiceName_IsAServiceEdge()
    {
        var map = Build(_shop);

        Assert.Contains(map.Edges, edge =>
            edge.From == "service:production:storefront" && edge.To == "service:production:orders-api");
        Assert.DoesNotContain(map.Nodes, node => node.Id == "external::orders-api");
    }

    [Fact]
    public void Build_DatabaseCall_MatchesTheDatabaseBlockByItsServer()
    {
        var blocks = new[]
        {
            Block(TelemetryBlock.Database("microsoft.sql_server", "SQL-01"), "sql-host"),
        };

        var map = Build(
            [Inbound("billing", 60), Call("billing", CallTargetKind.Database, "mssql sql-01", 600)],
            blocks);

        var db = Assert.Single(map.Nodes, node => node.Kind == "database");
        Assert.Equal(("microsoft.sql_server SQL-01", "SQL Server", "sql-host"), (db.Name, db.Label, db.Host));
        Assert.Equal("/metrics/databases/microsoft.sql_server/SQL-01", db.Href);
    }

    [Fact]
    public void Build_NodeFigures_AndAlerts_AreReadFromTheirInboundCallsAndOpenAlerts()
    {
        var alerts = new[] { Alert(AlertBlockKind.Service, "orders-api", AlertSeverity.Critical) };

        var map = Build(_shop, alerts: alerts);

        var orders = map.Nodes.Single(node => node.Name == "orders-api");
        Assert.Equal((2d, "critical", 1), (orders.CallsPerSecond, orders.State, orders.Alerts));
        Assert.Equal(300d / 7200, orders.ErrorRatio!.Value, 6);
        Assert.Equal("/metrics/services/orders-api?environment=production", orders.Href);
        Assert.Equal((5, 4, 2), (map.Summary.Nodes, map.Summary.Healthy, map.Summary.DegradedEdges));
        Assert.Equal("orders-api → pg-01 · 5.0% errors", map.Summary.WorstEdge);
    }

    [Fact]
    public void Build_Hosts_FrameTheBlocksThatRunOnThem()
    {
        var blocks = new[] { Block(new TelemetryBlock(AlertBlockKind.Service, "orders-api"), "app-01") };

        var map = Build(_shop, blocks);

        var group = Assert.Single(map.Groups, one => one.Kind == "host");
        Assert.Equal("app-01", group.Name);
        Assert.Equal(["service:production:orders-api"], group.NodeIds);
        Assert.Equal("app-01", map.Nodes.Single(node => node.Name == "orders-api").Host);
    }

    [Fact]
    public void Build_Focus_GivesTheBlastRadiusUpstreamAndTheSuspectsDownstream()
    {
        var map = Build(_shop, focus: "service:production:payments-api");

        Assert.NotNull(map.Focus);
        Assert.Equal(
            ["service:production:orders-api", "service:production:storefront"],
            map.Focus.BlastRadius.Order(StringComparer.Ordinal));
        Assert.Equal(["external::api.stripe.com"], map.Focus.Suspects);
        Assert.DoesNotContain(map.Nodes, node => node.Kind == "database");
    }

    [Fact]
    public void Build_FocusOnAHost_StandsForTheBlocksOnItWithTheirCallersAndWhatTheyCall()
    {
        var blocks = new[]
        {
            Block(new TelemetryBlock(AlertBlockKind.Service, "orders-api"), "app-01"),
            Block(new TelemetryBlock(AlertBlockKind.Service, "payments-api"), "APP-01"),
        };

        var map = Build(_shop, blocks, focus: "host:app-01");

        Assert.NotNull(map.Focus);
        Assert.Equal("host:app-01", map.Focus.Node);
        Assert.Equal(
            ["service:production:orders-api", "service:production:payments-api"],
            map.Focus.Members.Order(StringComparer.Ordinal));
        Assert.Equal(["service:production:storefront"], map.Focus.BlastRadius);
        Assert.Equal(
            ["database:production:postgresql pg-01", "external::api.stripe.com"],
            map.Focus.Suspects.Order(StringComparer.Ordinal));
        Assert.Equal(5, map.Nodes.Count);
    }

    [Fact]
    public void Build_FocusOnAHost_TakesInTheBlocksDeclaredToRunOnIt()
    {
        var catalog = TopologyCatalog.Empty with
        {
            Edges =
            [
                new TopologyDeclaredEdge("service:production:storefront", "host::web-01", "runs-on", "normal", null),
            ],
        };

        var map = Build(_shop, catalog: catalog, focus: "host:web-01");

        Assert.Equal(["service:production:storefront"], map.Focus!.Members);
        Assert.Empty(map.Focus.BlastRadius);
        Assert.Contains("service:production:orders-api", map.Focus.Suspects);
    }

    [Fact]
    public void Build_FocusOnAHostWithNothingOnIt_IsNoFocus()
    {
        var map = Build(_shop, focus: "host:idle-01");

        Assert.Null(map.Focus);
    }

    [Fact]
    public void Build_FocusWithoutItsEnvironment_FindsTheBlockOnlyOneEnvironmentHas()
    {
        var map = Build(_shop, focus: "database::postgresql pg-01");

        Assert.Equal("database:production:postgresql pg-01", map.Focus!.Node);
        Assert.Equal(["database:production:postgresql pg-01"], map.Focus.Members);
        Assert.Equal(["service:production:orders-api", "service:production:storefront"], map.Focus.BlastRadius);
    }

    [Fact]
    public void Build_FocusWithoutItsEnvironment_OnABlockOfTwoEnvironments_IsNoFocus()
    {
        var staging = _shop.Select(call => call with { Environment = "staging" });

        var map = Build([.. _shop, .. staging], focus: "service::orders-api");

        Assert.Null(map.Focus);
    }

    [Fact]
    public void Build_FocusOnABlock_IsItsOwnOnlyMember()
    {
        var map = Build(_shop, focus: "service:production:payments-api");

        Assert.Equal(["service:production:payments-api"], map.Focus!.Members);
    }

    [Fact]
    public void Build_DeclaredEdge_AddsItAndTheBlockOnlyItNames()
    {
        var catalog = TopologyCatalog.Empty with
        {
            Edges =
            [
                new TopologyDeclaredEdge(
                    "service:production:payments-api",
                    "external::adyen.com",
                    "calls",
                    "critical",
                    "Fallback when Stripe is down"),
            ],
        };

        var map = Build(_shop, catalog: catalog);

        var adyen = map.Nodes.Single(node => node.Id == "external::adyen.com");
        Assert.Equal(("Declared", true, "data"), (adyen.Label, adyen.Declared, adyen.Column));
        var edge = map.Edges.Single(edge => edge.To == "external::adyen.com");
        Assert.Equal(
            ("declared", "calls", "critical", "Fallback when Stripe is down", (double?)null),
            (edge.Source, edge.Kind, edge.Criticality, edge.Note, edge.CallsPerSecond));
    }

    [Fact]
    public void Build_DeclaredEdge_CountsInTheBlastRadius()
    {
        var catalog = TopologyCatalog.Empty with
        {
            Edges =
            [
                new TopologyDeclaredEdge(
                    "service:production:billing",
                    "service:production:payments-api",
                    "feeds",
                    null,
                    null),
            ],
        };

        var map = Build([.. _shop, Inbound("billing", 60)], catalog: catalog, focus: "service:production:payments-api");

        Assert.Contains("service:production:billing", map.Focus!.BlastRadius);
    }

    [Fact]
    public void Build_AgentRead_DrawsTheAgentReadingTheDatabase_OutsideTheBlastRadius()
    {
        var blocks = new[] { Block(TelemetryBlock.Database("microsoft.sql_server", "sql-01"), "sql-host") };
        var reads = new[] { new AgentRead("Office", "sql-host", "microsoft.sql_server", "sql-01", "production") };

        var map = Build(_shop, blocks, reads: reads, focus: "database:production:microsoft.sql_server sql-01");

        var agent = Assert.Single(map.Nodes, node => node.Kind == "agent");
        Assert.Equal(("Office", "Veyra agent", "sql-host"), (agent.Name, agent.Label, agent.Host));
        var read = Assert.Single(map.Edges, edge => edge.Kind == "reads");
        Assert.Equal(
            ("agents", agent.Id, "database:production:microsoft.sql_server sql-01"),
            (read.Source, read.From, read.To));
        Assert.Empty(map.Focus!.BlastRadius);
    }

    [Fact]
    public void Build_DatabaseSameAsTheAgentsServer_DrawsOneBlockWithTheLineAndBothNames()
    {
        // The application reaches the server as 127.0.0.1; the agent names it sql-01 (ADR 0055).
        var calls = new[] { Call("orders-api", CallTargetKind.Database, "microsoft.sql_server 127.0.0.1", 600) };
        var blocks = new[] { Block(TelemetryBlock.Database("microsoft.sql_server", "sql-01"), "sql-host") };
        var catalog = new TopologyCatalog(
            [],
            [
                new TopologyNodeSetting(
                    "database:production:microsoft.sql_server 127.0.0.1",
                    null,
                    null,
                    null,
                    false,
                    SameAs: "database:production:microsoft.sql_server sql-01"),
            ],
            []);

        var map = Build(calls, blocks, catalog: catalog);

        Assert.DoesNotContain(map.Nodes, node => node.Id == "database:production:microsoft.sql_server 127.0.0.1");
        var server = Assert.Single(map.Nodes, node => node.Kind == "database");
        Assert.Equal("database:production:microsoft.sql_server sql-01", server.Id);
        Assert.Equal(["127.0.0.1"], server.StandsFor);
        Assert.Equal(1.0 / 6, server.CallsPerSecond!.Value, 3);
        var line = Assert.Single(map.Edges);
        Assert.Equal(("service:production:orders-api", server.Id), (line.From, line.To));
    }

    [Fact]
    public void Build_HttpHostSameAsAService_RunsItsLinesToTheService()
    {
        var calls = new[]
        {
            Inbound("billing", 60),
            Call("orders-api", CallTargetKind.Http, "payments.internal", 120),
        };
        var catalog = new TopologyCatalog(
            [],
            [new TopologyNodeSetting("external::payments.internal", null, null, null, false, SameAs: "service:production:billing")],
            []);

        var map = Build(calls, catalog: catalog);

        Assert.DoesNotContain(map.Nodes, node => node.Kind == "external");
        Assert.Contains(
            map.Edges,
            edge => (edge.From, edge.To) == ("service:production:orders-api", "service:production:billing"));
    }

    [Fact]
    public void Build_SameAsABlockNotSeen_DrawsItSoTheLineHasSomewhereToGo()
    {
        var calls = new[] { Call("orders-api", CallTargetKind.Database, "microsoft.sql_server 127.0.0.1", 60) };
        var catalog = new TopologyCatalog(
            [],
            [
                new TopologyNodeSetting(
                    "database:production:microsoft.sql_server 127.0.0.1",
                    null,
                    null,
                    null,
                    false,
                    SameAs: "database:production:microsoft.sql_server sql-09"),
            ],
            []);

        var map = Build(calls, catalog: catalog);

        var server = Assert.Single(map.Nodes, node => node.Kind == "database");
        Assert.Equal(("microsoft.sql_server sql-09", true), (server.Name, server.Declared));
        Assert.Equal(server.Id, Assert.Single(map.Edges).To);
    }

    [Fact]
    public void Build_Catalog_SetsSystemsCriticalityPinsAndHiddenBlocks()
    {
        var catalog = new TopologyCatalog(
            [new TopologySystem("sys-1", "Shop", "critical")],
            [
                new TopologyNodeSetting(
                    "service:production:orders-api",
                    "sys-1",
                    "critical",
                    new TopologyPoint(40, 80),
                    false),
                new TopologyNodeSetting("external::api.stripe.com", null, null, null, true),
            ],
            []);

        var map = Build(_shop, catalog: catalog, mayEdit: true);

        var orders = map.Nodes.Single(node => node.Name == "orders-api");
        Assert.Equal(
            ("sys-1", "critical", 40d, 80d),
            (orders.System, orders.Criticality, orders.Pinned!.X, orders.Pinned.Y));
        var shop = Assert.Single(map.Groups, group => group.Kind == "system");
        Assert.Equal(("Shop", "critical"), (shop.Name, shop.Criticality));
        Assert.Equal(["service:production:orders-api"], shop.NodeIds);
        Assert.DoesNotContain(map.Nodes, node => node.Id == "external::api.stripe.com");
        Assert.DoesNotContain(map.Edges, edge => edge.To == "external::api.stripe.com");
        Assert.Equal("api.stripe.com", Assert.Single(map.Hidden!).Name);
        Assert.True(map.MayEdit);
    }

    [Fact]
    public void Build_PersonWhoSeesSomeBlocks_KeepsThemAndOnlyEdgesBetweenThem()
    {
        var blocks = new[] { Block(TelemetryBlock.Database("microsoft.sql_server", "sql-01"), "sql-host") };
        var reads = new[] { new AgentRead("Office", "sql-host", "microsoft.sql_server", "sql-01", "production") };
        string[] seen =
        [
            "service:production:orders-api",
            "service:production:payments-api",
            "database:production:microsoft.sql_server sql-01",
        ];

        var map = TopologyLayout.Build(
            _shop,
            blocks,
            [],
            _from,
            _to,
            null,
            reads: reads,
            sees: seen.Contains);

        Assert.Equal(
            [.. seen.Append("agent::Office").Order(StringComparer.Ordinal)],
            map.Nodes.Select(node => node.Id).Order(StringComparer.Ordinal));
        Assert.Equal(
            [
                "agent::Office->database:production:microsoft.sql_server sql-01#reads",
                "service:production:orders-api->service:production:payments-api",
            ],
            map.Edges.Select(edge => edge.Id).Order(StringComparer.Ordinal));
        Assert.Equal(4, map.Summary.Nodes);
    }

    [Fact]
    public void Build_FocusOnABlockNotSeen_IsNoFocus()
    {
        var map = TopologyLayout.Build(
            _shop,
            [],
            [],
            _from,
            _to,
            "service:production:storefront",
            sees: id => id == "service:production:orders-api");

        Assert.Null(map.Focus);
        Assert.Equal(["service:production:orders-api"], map.Nodes.Select(node => node.Id));
    }

    [Fact]
    public void Build_Path_RunsFromAnEntryToTheBlockAndOnAlongItsFailingCalls()
    {
        var map = Build(_shop, path: "service:production:orders-api");

        Assert.Equal(
            [
                "service:production:storefront",
                "service:production:orders-api",
                "database:production:postgresql pg-01",
            ],
            map.Path);
    }

    [Fact]
    public void Build_PathToABlockWhoseCallsAreHealthy_StopsAtTheBlock()
    {
        var map = Build(_shop, path: "service:production:payments-api");

        Assert.Equal(
            ["service:production:storefront", "service:production:orders-api", "service:production:payments-api"],
            map.Path);
    }

    [Fact]
    public void Build_NoPathAsked_AnswersNoPath()
    {
        Assert.Null(Build(_shop).Path);
        Assert.Null(Build(_shop, path: "service:production:nobody").Path);
    }

    [Fact]
    public void Build_Groups_CountTheirCriticalsWarningsAndCalm()
    {
        var catalog = new TopologyCatalog(
            [new TopologySystem("sys-1", "Shop", null)],
            [
                new TopologyNodeSetting("service:production:orders-api", "sys-1", null, null, false),
                new TopologyNodeSetting("service:production:storefront", "sys-1", null, null, false),
                new TopologyNodeSetting("service:production:payments-api", "sys-1", null, null, false),
            ],
            []);
        var alerts = new[]
        {
            Alert(AlertBlockKind.Service, "orders-api", AlertSeverity.Critical),
            Alert(AlertBlockKind.Service, "payments-api", AlertSeverity.Warning),
        };

        var map = Build(_shop, alerts: alerts, catalog: catalog);

        var shop = Assert.Single(map.Groups, group => group.Kind == "system");
        Assert.Equal((1, 1, 1), (shop.Criticals, shop.Warnings, shop.Calm));
    }

    [Fact]
    public void Build_HostGroup_CarriesTheHostsOwnWorstAlert()
    {
        var blocks = new[] { Block(new TelemetryBlock(AlertBlockKind.Service, "orders-api"), "web-02") };
        var alerts = new[]
        {
            Alert(AlertBlockKind.Host, "web-02", AlertSeverity.Warning),
            Alert(AlertBlockKind.Host, "web-02", AlertSeverity.Critical),
            Alert(AlertBlockKind.Host, "web-09", AlertSeverity.Warning),
        };

        var map = Build(_shop, blocks, alerts);

        var web02 = Assert.Single(map.Groups, group => group.Id == "host:web-02");
        Assert.Equal(("critical", 2), (web02.State, web02.Alerts));
        // A host with an alert but no block on it still has its group, so its alert has a place.
        var web09 = Assert.Single(map.Groups, group => group.Id == "host:web-09");
        Assert.Equal(("warning", 0), (web09.State, web09.NodeIds.Count));
        Assert.All(map.Groups.Where(group => group.Kind != "host"), group => Assert.Null(group.State));
    }

    [Fact]
    public void Build_Environments_EachHaveAGroup()
    {
        var map = Build(_shop);

        var production = Assert.Single(map.Groups, group => group.Kind == "environment");
        Assert.Equal(("environment:production", "production"), (production.Id, production.Name));
        Assert.Equal(
            map.Nodes.Where(node => node.Environment == "production").Select(node => node.Id),
            production.NodeIds);
    }

    [Fact]
    public void Build_Simple_LeavesOutAgentsDeclaredBlocksTheTrayAndEditing()
    {
        var blocks = new[] { Block(TelemetryBlock.Database("microsoft.sql_server", "sql-01"), "sql-host") };
        var reads = new[] { new AgentRead("Office", "sql-host", "microsoft.sql_server", "sql-01", "production") };
        var catalog = new TopologyCatalog(
            [],
            [new TopologyNodeSetting("external::api.stripe.com", null, null, null, true)],
            [new TopologyDeclaredEdge("service:production:payments-api", "external::adyen.com", "calls", null, null)]);

        var map = TopologyLayout.Build(
            _shop,
            blocks,
            [],
            _from,
            _to,
            null,
            catalog,
            reads,
            mayEdit: true,
            simple: true);

        Assert.DoesNotContain(map.Nodes, node => node.Kind == "agent" || node.Declared);
        Assert.DoesNotContain(map.Edges, edge => edge.Source is "agents" or "declared");
        Assert.DoesNotContain(map.Nodes, node => node.Id == "external::api.stripe.com");
        Assert.Empty(map.Hidden!);
        Assert.False(map.MayEdit);
    }

    [Fact]
    public void Build_WithPlaces_AnswersThoseOfTheGroupsAndBlocksShown()
    {
        var catalog = TopologyCatalog.Empty with
        {
            Systems = [new TopologySystem("sys-shop", "Shop", null)],
            Nodes = [new TopologyNodeSetting("service:production:orders-api", "sys-shop", null, null, false)],
            GroupPlaces =
            [
                new TopologyGroupPlace("system", "sys-shop", 40, 40, 400, 240, null),
                new TopologyGroupPlace("system", "none", 500, 40, 400, 240, null),
                new TopologyGroupPlace("system", "sys-gone", 40, 400, 400, 240, null),
            ],
            BlockPlaces =
            [
                new TopologyBlockPlace("system", "service:production:orders-api", "sys-shop", 16, 48),
                new TopologyBlockPlace("system", "service:production:nobody", "none", 16, 48),
            ],
        };

        var map = Build(_shop, catalog: catalog);

        Assert.Equal(["sys-shop", "none"], map.GroupPlaces!.Select(place => place.Id));
        Assert.Equal("service:production:orders-api", Assert.Single(map.BlockPlaces!).Id);
    }

    private static TopologyResponse Build(
        IReadOnlyList<CallCount> calls,
        IReadOnlyList<MetricBlockSeen>? blocks = null,
        IReadOnlyList<AlertState>? alerts = null,
        string? focus = null,
        TopologyCatalog? catalog = null,
        IReadOnlyList<AgentRead>? reads = null,
        bool mayEdit = false,
        string? path = null) =>
        TopologyLayout.Build(calls, blocks ?? [], alerts ?? [], _from, _to, focus, catalog, reads, mayEdit, path: path);

    private static CallCount Inbound(string service, long calls, long errors = 0) =>
        new("production", service, CallTargetKind.Inbound, "", calls, errors, 120);

    private static CallCount Call(string service, CallTargetKind kind, string target, long calls, long errors = 0) =>
        new("production", service, kind, target, calls, errors, 50);

    private static MetricBlockSeen Block(TelemetryBlock block, string host) =>
        new(block, "production", host, [host], 1, new Dictionary<string, string>(), _from, _to);

    private static AlertState Alert(AlertBlockKind kind, string name, AlertSeverity severity) => new(
        Guid.NewGuid(),
        "error-rate",
        "production",
        new AlertSubject(kind, name),
        severity,
        0.05,
        0.05,
        0.02,
        TimeSpan.FromMinutes(5),
        _from,
        _to,
        null);
}
