using Veyra.Core.Alerts;
using Veyra.Core.Topology;
using Veyra.Core.Uptime;
using Veyra.Query.Incidents;

namespace Veyra.Query.Tests.Incidents;

/// <summary>
/// The things of an incident's strip (ADR 0058): one per block, each with its area and state, and the likely cause
/// first. Pure; no database.
/// </summary>
public sealed class IncidentThingsTests
{
    private const string _sqlServer = "microsoft.sql_server sql-01";

    private static readonly DateTimeOffset _noon = new(2026, 12, 3, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Of_ContainerOnAFillingHost_TheHostIsTheCauseAndTheContainerRunsOnIt()
    {
        var incident = Incident(
            Alert("container-memory", AlertSubject.Container("shop-api", "web-01"), 0, AlertSeverity.Critical),
            Alert("disk-space", AlertSubject.Host("web-01", "/"), 5, AlertSeverity.Warning));

        var things = IncidentThings.Of(incident, [], [], [], _ => true);

        Assert.Equal(IncidentThings.DependedOn, things.Reason);
        Assert.Equal(
            [
                ("host::web-01", true, "resources", "Warning", (string?)null),
                ("container::web-01/shop-api", false, "now", "Critical", "runs-on"),
            ],
            things.Items.Select(thing => (thing.Id, thing.Cause, thing.Area, thing.Health, thing.Via)));
    }

    [Fact]
    public void Of_ContainerWithoutItsHost_HasNoPageToOpen()
    {
        var incident = Incident(
            Alert("container-memory", AlertSubject.Container("shop-api", null), 0, AlertSeverity.Critical));

        var thing = Assert.Single(IncidentThings.Of(incident, [], [], [], _ => true).Items);

        Assert.Equal(((string?)null, false, "shop-api"), (thing.Id, thing.Opens, thing.Label));
    }

    [Fact]
    public void Of_ServiceCalledOverHttpByItsHostName_DependsAsTheMapJoinsIt()
    {
        var incident = Incident(
            Alert("latency-p95", AlertSubject.Service("web"), 0, AlertSeverity.Critical),
            Alert("error-rate", AlertSubject.Service("orders"), 1, AlertSeverity.Critical));

        var things = IncidentThings.Of(
            incident,
            [],
            [Call("web", CallTargetKind.Http, "orders.shop.svc:8080")],
            [],
            _ => true);

        Assert.Equal(
            [("orders", true), ("web", false)],
            things.Items.Select(thing => (thing.Name, thing.Cause)));
    }

    [Fact]
    public void Of_TwoServicesCallingADatabaseServer_TheServerIsTheCause()
    {
        var incident = Incident(
            Alert("latency-p95", AlertSubject.Service("orders-api"), 0, AlertSeverity.Critical),
            Alert("db-blocking", AlertSubject.Database(_sqlServer), 2, AlertSeverity.Critical),
            Alert("latency-p95", AlertSubject.Service("billing-api"), 3, AlertSeverity.Warning));
        CallCount[] calls =
        [
            Call("orders-api", CallTargetKind.Database, "mssql sql-01.corp.local"),
            Call("billing-api", CallTargetKind.Database, "mssql SQL-01"),
            Call("orders-api", CallTargetKind.Http, "payments:443"),
        ];

        var things = IncidentThings.Of(incident, [], calls, [], _ => true);

        Assert.Equal(
            [
                ($"database::{_sqlServer}", true, "blocking", (string?)null, 2),
                ("service:production:orders-api", false, "routes", "calls", 0),
                ("service:production:billing-api", false, "routes", "calls", 0),
            ],
            things.Items.Select(thing => (thing.Id, thing.Cause, thing.Area, thing.Via, thing.DependedOnBy)));
    }

    [Fact]
    public void Of_ACallChain_TheEndOfTheChainIsTheCause()
    {
        var incident = Incident(
            Alert("error-rate", AlertSubject.Service("web"), 0, AlertSeverity.Critical),
            Alert("error-rate", AlertSubject.Service("orders"), 1, AlertSeverity.Critical),
            Alert("error-rate", AlertSubject.Service("stock"), 2, AlertSeverity.Warning));
        CallCount[] calls =
        [
            Call("web", CallTargetKind.Service, "orders"),
            Call("orders", CallTargetKind.Http, "stock.internal:8080"),
        ];

        var things = IncidentThings.Of(incident, [], calls, [], _ => true);

        Assert.Equal(
            [("stock", (string?)null), ("orders", "calls"), ("web", "through")],
            things.Items.Select(thing => (thing.Name, thing.Via)));
    }

    [Fact]
    public void Of_NothingDependsOnAnother_TheFirstAlertsThingIsTheCause()
    {
        var incident = Incident(
            Alert("error-rate", AlertSubject.Service("billing"), 4, AlertSeverity.Critical),
            Alert("disk-space", AlertSubject.Host("web-01", "/"), 0, AlertSeverity.Warning));

        var things = IncidentThings.Of(incident, [], [], [], _ => true);

        Assert.Equal(IncidentThings.FirstAlert, things.Reason);
        Assert.Equal(["web-01", "billing"], things.Items.Select(thing => thing.Name));
        Assert.True(things.Items[0].Cause);
    }

    [Fact]
    public void Of_AServiceRunningOnTheHost_DependsOnItThroughTheLinks()
    {
        var incident = Incident(
            Alert("error-rate", AlertSubject.Service("orders"), 0, AlertSeverity.Critical),
            Alert("disk-space", AlertSubject.Host("web-01", "/"), 1, AlertSeverity.Critical));
        BlockLink[] links = [new(AlertBlockKind.Service, "orders", "production", "web-01")];

        var things = IncidentThings.Of(incident, links, [], [], _ => true);

        Assert.Equal([("web-01", (string?)null), ("orders", "runs-on")], things.Items.Select(thing => (thing.Name, thing.Via)));
    }

    [Fact]
    public void Of_SeveralAlertsOnOneThing_CountsTheOpenOnesAndLeadsWithTheWorst()
    {
        var resolved = Alert("db-log-full", AlertSubject.Database(_sqlServer, "Orders"), 0, AlertSeverity.Critical) with
        {
            ResolvedAt = _noon.AddMinutes(3),
        };
        var incident = Incident(
            resolved,
            Alert("db-backup-age", AlertSubject.Database(_sqlServer, "Orders"), 1, AlertSeverity.Warning),
            Alert("db-blocking", AlertSubject.Database(_sqlServer), 2, AlertSeverity.Critical));

        var thing = Assert.Single(IncidentThings.Of(incident, [], [], [], _ => true).Items);

        Assert.Equal(
            ("Critical", 2, "db-blocking", "blocking", "sql-01"),
            (thing.Health, thing.Alerts, thing.Rule, thing.Area, thing.Label));
    }

    [Fact]
    public void Of_AllAlertsOfAThingResolved_IsOkWithItsWorstAlertLeading()
    {
        var incident = Incident(
            Alert("error-rate", AlertSubject.Service("orders"), 0, AlertSeverity.Critical) with
            {
                ResolvedAt = _noon.AddMinutes(9),
            });

        var thing = Assert.Single(IncidentThings.Of(incident, [], [], [], _ => true).Items);

        Assert.Equal(("Ok", 0, "error-rate"), (thing.Health, thing.Alerts, thing.Rule));
    }

    [Fact]
    public void Of_Check_IsNamedByItsIdAndAThingWhoseAreaThePersonMayNotViewDoesNotOpen()
    {
        var check = new CheckHealth(
            Guid.CreateVersion7(),
            "production",
            "Shop home",
            "http",
            "https://shop.example.com",
            UptimeState.Down,
            _noon,
            null,
            null);
        var incident = Incident(
            Alert("check-down", AlertSubject.Check("Shop home"), 0, AlertSeverity.Critical),
            Alert("check-down", AlertSubject.Check("Gone"), 1, AlertSeverity.Critical));

        var things = IncidentThings.Of(incident, [], [], [check], kind => kind != "check").Items;

        Assert.Equal(
            [($"check:production:{check.Id}", false), (null, false)],
            things.Select(thing => (thing.Id, thing.Opens)));
        Assert.Equal(["Shop home", "Gone"], things.Select(thing => thing.Label));
    }

    private static IncidentState Incident(params AlertState[] alerts) =>
        new(Guid.CreateVersion7(), 42, "production", _noon, null, alerts, "Checkout is slow");

    private static AlertState Alert(string rule, AlertSubject subject, int minutes, AlertSeverity severity) => new(
        Guid.CreateVersion7(),
        rule,
        "production",
        subject,
        severity,
        2,
        2,
        1,
        TimeSpan.FromMinutes(5),
        _noon.AddMinutes(minutes),
        _noon.AddMinutes(minutes),
        null);

    private static CallCount Call(string service, CallTargetKind kind, string target) =>
        new("production", service, kind, target, 100, 0, 12);
}
