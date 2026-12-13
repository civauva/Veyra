using Veyra.Core.Alerts;
using Veyra.Core.Things;

namespace Veyra.Core.Tests.Things;

/// <summary>The areas of a thing's page per kind, and the area each rule's alerts light (ADR 0058).</summary>
public sealed class ThingAreasTests
{
    private const string _sqlServer = "microsoft.sql_server";

    [Fact]
    public void Of_Service_ListsItsAreasInOrder()
    {
        Assert.Equal(
            ["now", "routes", "runtime", "dependencies", "logs", "checks"],
            ThingAreas.Of(ThingKinds.Service));
    }

    [Fact]
    public void Of_Host_ListsItsAreasInOrder()
    {
        Assert.Equal(
            ["now", "resources", "programs", "containers", "dependencies", "checks"],
            ThingAreas.Of(ThingKinds.Host));
    }

    [Fact]
    public void Of_SqlServer_ListsTheServersAreasInOrder()
    {
        Assert.Equal(
            ["now", "live", "queries", "waits", "blocking", "backups", "storage", "jobs", "events", "server"],
            ThingAreas.Of(ThingKinds.Database, _sqlServer));
    }

    [Theory]
    [InlineData("postgresql")]
    [InlineData("postgres")]
    [InlineData("PostgreSQL")]
    public void Of_PostgresServer_HasOnlyNow(string engine)
    {
        Assert.Equal(["now"], ThingAreas.Of(ThingKinds.Database, engine));
    }

    [Fact]
    public void Of_Container_HasOnlyNow()
    {
        Assert.Equal(["now"], ThingAreas.Of(ThingKinds.Container));
    }

    [Fact]
    public void Of_Job_HasNowAndRuns()
    {
        Assert.Equal(["now", "runs"], ThingAreas.Of(ThingKinds.Job));
    }

    [Fact]
    public void Of_Check_HasNowOutagesAndRuns()
    {
        Assert.Equal(["now", "outages", "runs"], ThingAreas.Of(ThingKinds.Check));
    }

    [Fact]
    public void Of_UnknownKind_Throws()
    {
        Assert.Throws<ArgumentException>(() => ThingAreas.Of("printer"));
    }

    [Theory]
    [InlineData(ThingKinds.Service, "error-rate", "routes")]
    [InlineData(ThingKinds.Service, "latency-p95", "routes")]
    [InlineData(ThingKinds.Service, "n-plus-one", "routes")]
    [InlineData(ThingKinds.Service, "new-issue", "now")]
    [InlineData(ThingKinds.Service, "disk-space", "now")]
    [InlineData(ThingKinds.Host, "disk-space", "resources")]
    [InlineData(ThingKinds.Host, "disk-filling", "resources")]
    [InlineData(ThingKinds.Host, "agent-loss", "now")]
    [InlineData(ThingKinds.Host, "error-rate", "now")]
    [InlineData(ThingKinds.Container, "container-restarts", "now")]
    [InlineData(ThingKinds.Check, "uptime-down", "now")]
    [InlineData(ThingKinds.Check, "certificate-expiry", "now")]
    [InlineData(ThingKinds.Service, "job-failed", "now")]
    [InlineData(ThingKinds.Job, "job-failed", "runs")]
    [InlineData(ThingKinds.Job, "db-agent-job", "runs")]
    [InlineData(ThingKinds.Job, "db-job-overrun", "runs")]
    [InlineData(ThingKinds.Job, "db-job-late", "runs")]
    [InlineData(ThingKinds.Job, "error-rate", "now")]
    public void AreaOf_RuleOfAKind_IsItsArea(string kind, string rule, string area)
    {
        Assert.Equal(area, ThingAreas.AreaOf(kind, null, rule));
    }

    [Theory]
    [InlineData("db-tempdb-session", "live")]
    [InlineData("db-plan-regression", "queries")]
    [InlineData("db-long-query", "queries")]
    [InlineData("db-blocking", "blocking")]
    [InlineData("db-deadlocks", "blocking")]
    [InlineData("db-head-blocker", "blocking")]
    [InlineData("db-open-transaction", "blocking")]
    [InlineData("db-backup-age", "backups")]
    [InlineData("db-log-backup-age", "backups")]
    [InlineData("db-log-chain", "backups")]
    [InlineData("db-volume-space", "storage")]
    [InlineData("db-log-full", "storage")]
    [InlineData("db-vlf-count", "storage")]
    [InlineData("db-wraparound", "storage")]
    [InlineData("db-agent-job", "jobs")]
    [InlineData("db-agent-stopped", "jobs")]
    [InlineData("db-job-overrun", "jobs")]
    [InlineData("db-job-late", "jobs")]
    [InlineData("db-severe-error", "events")]
    [InlineData("db-memory-error", "events")]
    [InlineData("db-login-failures", "events")]
    [InlineData("db-memory-dump", "events")]
    [InlineData("db-offline", "storage")]
    [InlineData("db-checkdb-age", "storage")]
    [InlineData("db-damaged-pages", "storage")]
    [InlineData("db-cpu-other", "server")]
    [InlineData("db-connections", "server")]
    [InlineData("agent-loss", "server")]
    public void AreaOf_SqlServerRule_IsItsArea(string rule, string area)
    {
        Assert.Equal(area, ThingAreas.AreaOf(ThingKinds.Database, _sqlServer, rule));
    }

    [Theory]
    [InlineData("db-blocking")]
    [InlineData("db-wraparound")]
    [InlineData("db-connections")]
    public void AreaOf_PostgresRule_IsNow(string rule)
    {
        Assert.Equal("now", ThingAreas.AreaOf(ThingKinds.Database, "postgresql", rule));
    }

    [Fact]
    public void Rank_NoAlerts_EveryAreaOkInTheKindsOrder()
    {
        var ranked = ThingAreas.Rank(ThingKinds.Host, null, []);

        Assert.Equal(
            ["now", "resources", "programs", "containers", "dependencies", "checks"],
            ranked.Select(area => area.Area));
        Assert.All(ranked, area => Assert.Equal(("Ok", 0), (area.Health, area.Alerts)));
    }

    [Fact]
    public void Rank_Alerts_NowFirstWithTheWorstThenWorstFirstTiesInOrder()
    {
        var ranked = ThingAreas.Rank(
            ThingKinds.Database,
            _sqlServer,
            [
                new ThingAlert("db-log-full", AlertSeverity.Warning),
                new ThingAlert("db-blocking", AlertSeverity.Warning),
                new ThingAlert("db-backup-age", AlertSeverity.Critical),
                new ThingAlert("db-head-blocker", AlertSeverity.Warning),
            ]);

        Assert.Equal(
            [
                new ThingAreaState("now", "Critical", 4),
                new ThingAreaState("backups", "Critical", 1),
                new ThingAreaState("blocking", "Warning", 2),
                new ThingAreaState("storage", "Warning", 1),
                new ThingAreaState("live", "Ok", 0),
                new ThingAreaState("queries", "Ok", 0),
                new ThingAreaState("waits", "Ok", 0),
                new ThingAreaState("jobs", "Ok", 0),
                new ThingAreaState("events", "Ok", 0),
                new ThingAreaState("server", "Ok", 0),
            ],
            ranked);
    }

    [Fact]
    public void Rank_FailedJob_LightsNowAndRuns()
    {
        var ranked = ThingAreas.Rank(ThingKinds.Job, null, [new ThingAlert("job-failed", AlertSeverity.Warning)]);

        Assert.Equal(
            [new ThingAreaState("now", "Warning", 1), new ThingAreaState("runs", "Warning", 1)],
            ranked);
    }

    [Fact]
    public void Rank_OnlyAnAlertOfNow_LightsNowAlone()
    {
        var ranked = ThingAreas.Rank(
            ThingKinds.Service,
            null,
            [new ThingAlert("new-issue", AlertSeverity.Warning)]);

        Assert.Equal(new ThingAreaState("now", "Warning", 1), ranked[0]);
        Assert.All(ranked.Skip(1), area => Assert.Equal("Ok", area.Health));
    }

    [Fact]
    public void Rank_AdviceBelowAWarning_RanksTheAdviceAreaAfterTheWarningOne()
    {
        var ranked = ThingAreas.Rank(
            ThingKinds.Service,
            null,
            [new ThingAlert("n-plus-one", AlertSeverity.Advice), new ThingAlert("agent-loss", AlertSeverity.Warning)]);

        Assert.Equal(
            [new ThingAreaState("now", "Warning", 2), new ThingAreaState("routes", "Advice", 1)],
            ranked.Take(2));
    }

    [Theory]
    [InlineData(new[] { AlertSeverity.Advice }, "Ok")]
    [InlineData(new[] { AlertSeverity.Advice, AlertSeverity.Warning }, "Warning")]
    [InlineData(new[] { AlertSeverity.Warning, AlertSeverity.Critical }, "Critical")]
    [InlineData(new AlertSeverity[0], "Ok")]
    public void HealthOfThing_OpenAlerts_IgnoresAdvice(AlertSeverity[] severities, string expected)
    {
        Assert.Equal(expected, ThingAreas.HealthOfThing(severities));
    }

    [Fact]
    public void HealthOf_OnlyAdvice_IsAdvice()
    {
        Assert.Equal("Advice", ThingAreas.HealthOf([AlertSeverity.Advice]));
    }

    [Fact]
    public void WithAdvice_NoRows_LeavesTheStripAsItIs()
    {
        var ranked = ThingAreas.Rank(ThingKinds.Service, null, []);

        Assert.Same(ranked, ThingAreas.WithAdvice(ranked, 0));
    }

    [Fact]
    public void WithAdvice_Rows_ComeAfterWorseAreasAndBeforeTheOkOnes()
    {
        var ranked = ThingAreas.Rank(
            ThingKinds.Service,
            null,
            [new ThingAlert("error-rate", AlertSeverity.Warning), new ThingAlert("logs-rule", AlertSeverity.Advice)]);

        var strip = ThingAreas.WithAdvice(ranked, 3);

        Assert.Equal(
            ["now", "routes", "advice", "runtime", "dependencies", "logs", "checks"],
            strip.Select(area => area.Area));
        Assert.Equal(new ThingAreaState("advice", "Advice", 3), strip[2]);
    }

    [Fact]
    public void WithAdvice_ThingWithoutAlerts_PutsAdviceRightAfterNow()
    {
        var strip = ThingAreas.WithAdvice(ThingAreas.Rank(ThingKinds.Job, null, []), 1);

        Assert.Equal(["now", "advice", "runs"], strip.Select(area => area.Area));
    }
}
