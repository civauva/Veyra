using Veyra.Core.Alerts;
using Veyra.Core.Security;
using Veyra.Core.Things;
using Veyra.Query.Things;

namespace Veyra.Query.Tests.Things;

/// <summary>
/// Which open alerts belong to a thing (ADR 0058): those of its block, as the lists light their items, within what the
/// person sees.
/// </summary>
public class ThingAlertsTests
{
    private static readonly DateTimeOffset _now = new(2026, 12, 3, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Of_Service_OnlyItsOwnOpenAlertsOfItsEnvironmentOrNone()
    {
        var target = ThingTarget.Block(new ThingId(ThingKinds.Service, "production", "checkout"));
        AlertState[] alerts =
        [
            Alert("error-rate", "production", AlertSubject.Service("checkout")),
            Alert("latency-p95", null, AlertSubject.Service("checkout")),
            Alert("error-rate", "staging", AlertSubject.Service("checkout")),
            Alert("error-rate", "production", AlertSubject.Service("billing")),
            Alert("error-rate", "production", AlertSubject.Host("checkout")),
            Alert("n-plus-one", "production", AlertSubject.Service("checkout")) with { ResolvedAt = _now },
        ];

        var own = ThingAlerts.Of(target, alerts, ReadScope.Everything);

        Assert.Equal(["error-rate", "latency-p95"], own.Select(alert => alert.Rule));
    }

    [Fact]
    public void Of_Host_AlertsOfItsNameInAnyEnvironment_AsTheHostsListLightsIt()
    {
        var target = ThingTarget.Block(new ThingId(ThingKinds.Host, "", "web-01"));
        AlertState[] alerts =
        [
            Alert("disk-space", "production", AlertSubject.Host("web-01", "/")),
            Alert("disk-filling", null, AlertSubject.Host("web-01", "/var")),
            Alert("disk-space", "production", AlertSubject.Host("web-02", "/")),
        ];

        var own = ThingAlerts.Of(target, alerts, ReadScope.Everything);

        Assert.Equal(["disk-space", "disk-filling"], own.Select(alert => alert.Rule));
    }

    [Fact]
    public void Of_ContainerWithItsHost_OnlyTheAlertsOfThatHostsContainer()
    {
        var target = ThingTarget.Block(new ThingId(ThingKinds.Container, "", "web-01/shop-api"));
        AlertState[] alerts =
        [
            Alert("container-restarts", null, AlertSubject.Container("shop-api", "web-01")),
            Alert("container-memory", null, AlertSubject.Container("shop-api", "web-02")),
            Alert("container-memory", null, AlertSubject.Container("web-01/shop-api", null)),
        ];

        var own = ThingAlerts.Of(target, alerts, ReadScope.Everything);

        Assert.Equal("shop-api", target.Name);
        Assert.Equal("web-01", target.Part);
        Assert.Equal(["container-restarts"], own.Select(alert => alert.Rule));
    }

    [Fact]
    public void Of_ContainerByNameAlone_AlertsOfItsNameOnAnyHost()
    {
        var target = ThingTarget.Block(new ThingId(ThingKinds.Container, "", "shop-api"));
        AlertState[] alerts =
        [
            Alert("container-restarts", null, AlertSubject.Container("shop-api", "web-01")),
            Alert("container-memory", null, AlertSubject.Container("shop-api", "web-02")),
        ];

        var own = ThingAlerts.Of(target, alerts, ReadScope.Everything);

        Assert.Equal(["container-restarts", "container-memory"], own.Select(alert => alert.Rule));
    }

    [Fact]
    public void Of_Job_OnlyTheAlertsOfItsServerThatNameIt()
    {
        var target = new ThingTarget(
            new ThingId(ThingKinds.Job, "production", "id"),
            AlertBlockKind.Database,
            "microsoft.sql_server SQL-01",
            "production",
            "Nightly backup",
            ByEnvironment: true);
        AlertState[] alerts =
        [
            Alert("db-agent-job", "production", AlertSubject.Database("microsoft.sql_server SQL-01", "Nightly backup")),
            Alert("db-agent-job", "production", AlertSubject.Database("microsoft.sql_server SQL-01", "Other job")),
            Alert("db-blocking", "production", AlertSubject.Database("microsoft.sql_server SQL-01")),
        ];

        var own = ThingAlerts.Of(target, alerts, ReadScope.Everything);

        Assert.Equal("Other job", Assert.Single(ThingAlerts.Of(
            target with { Part = "Other job" },
            alerts,
            ReadScope.Everything)).Subject.Part);
        Assert.Equal("Nightly backup", Assert.Single(own).Subject.Part);
    }

    [Fact]
    public void Of_TracedJob_OnlyTheJobAlertsOfItsServiceThatNameIt()
    {
        var target = new ThingTarget(
            new ThingId(ThingKinds.Job, "production", "id"),
            AlertBlockKind.Service,
            "CustomerSync",
            "production",
            "Nightly sync",
            ByEnvironment: true);
        AlertState[] alerts =
        [
            Alert("job-failed", "production", new AlertSubject(AlertBlockKind.Service, "CustomerSync", "Nightly sync")),
            Alert("job-failed", "staging", new AlertSubject(AlertBlockKind.Service, "CustomerSync", "Nightly sync")),
            Alert("job-failed", "production", new AlertSubject(AlertBlockKind.Service, "CustomerSync", "Other job")),
            Alert("error-rate", "production", AlertSubject.Service("CustomerSync")),

            // Another rule's part that happens to read as the job's name is not the job's.
            Alert("n-plus-one", "production", new AlertSubject(AlertBlockKind.Service, "CustomerSync", "Nightly sync")),
        ];

        var own = ThingAlerts.Of(target, alerts, ReadScope.Everything);

        var alert = Assert.Single(own);
        Assert.Equal(("job-failed", "production"), (alert.Rule, alert.Environment));
    }

    [Fact]
    public void Of_PersonWhoSeesOtherBlocks_LeavesTheirAlertsOut()
    {
        var target = ThingTarget.Block(new ThingId(ThingKinds.Host, "", "web-01"));
        var scope = new ReadScope(
            new HashSet<string> { "production" },
            new VisibleBlocks(["host:production:web-01"]));
        AlertState[] alerts =
        [
            Alert("disk-space", "production", AlertSubject.Host("web-01", "/")),
            Alert("disk-space", "staging", AlertSubject.Host("web-01", "/")),
        ];

        var own = ThingAlerts.Of(target, alerts, scope);

        Assert.Equal("production", Assert.Single(own).Environment);
    }

    private static AlertState Alert(string rule, string? environment, AlertSubject subject) => new(
        Guid.CreateVersion7(),
        rule,
        environment,
        subject,
        AlertSeverity.Critical,
        1,
        1,
        0.5,
        TimeSpan.FromMinutes(5),
        _now.AddMinutes(-10),
        _now.AddMinutes(-1),
        null);
}
