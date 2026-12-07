using Veyra.Core.Alerts;
using Veyra.Core.Jobs;
using Veyra.Core.Telemetry;
using Veyra.Core.Things;
using Veyra.Query.Home;
using Veyra.Query.Jobs;
using Veyra.Query.Overview;
using Veyra.Query.Resources.Api;

namespace Veyra.Query.Tests.Overview;

/// <summary>The thing a red or amber figure opens (ADR 0058), worked out from the whole lists, not from rows shown.</summary>
public class OverviewTargetsTests
{
    private static readonly DateTimeOffset _end = new(2026, 11, 26, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public void WorstService_CriticalAfterWarnings_IsTheFirstWithACritical()
    {
        ServiceItemResponse[] services =
        [
            Service("billing", BlockHealth.Warning),
            Service("orders", BlockHealth.Ok),
            Service("payments", BlockHealth.Critical),
            Service("ledger", BlockHealth.Critical),
        ];

        Assert.Equal(new ThingId(ThingKinds.Service, "production", "payments"), OverviewTargets.WorstService(services));
    }

    [Fact]
    public void WorstService_OnlyWarnings_IsTheFirstWithAWarning()
    {
        ServiceItemResponse[] services = [Service("orders", BlockHealth.Ok), Service("billing", BlockHealth.Warning)];

        Assert.Equal(new ThingId(ThingKinds.Service, "production", "billing"), OverviewTargets.WorstService(services));
    }

    [Fact]
    public void WorstService_EveryServiceHealthy_IsNone()
    {
        Assert.Null(OverviewTargets.WorstService([Service("orders", BlockHealth.Ok)]));
    }

    [Fact]
    public void SilentHost_SilentContainerBeforeSilentHost_IsTheHost()
    {
        HostItemResponse[] hosts =
        [
            Host("web-01", "host", silent: false),
            Host("shop-api", "container", silent: true),
            Host("branch-01", "host", silent: true),
        ];

        Assert.Equal(new ThingId(ThingKinds.Host, "", "branch-01"), OverviewTargets.SilentHost(hosts));
    }

    [Fact]
    public void SilentHost_OnlyAContainerSilent_IsNone()
    {
        Assert.Null(OverviewTargets.SilentHost([Host("shop-api", "container", silent: true)]));
    }

    [Fact]
    public void MostErrors_SeveralServicesErring_IsTheOneWithTheMostErroredRequests()
    {
        ServiceItemResponse[] services =
        [
            Service("billing", BlockHealth.Ok, requestsPerMinute: 10, errorRatio: 0.5),
            Service("orders", BlockHealth.Ok, requestsPerMinute: 1000, errorRatio: 0.01),
            Service("ledger", BlockHealth.Ok, requestsPerMinute: 1000, errorRatio: 0),
        ];

        Assert.Equal(new ThingId(ThingKinds.Service, "production", "orders"), OverviewTargets.MostErrors(services));
    }

    [Fact]
    public void MostErrors_NoErrors_IsNone()
    {
        Assert.Null(OverviewTargets.MostErrors([Service("orders", BlockHealth.Ok, requestsPerMinute: 10, errorRatio: null)]));
    }

    [Fact]
    public void FailedJob_SeveralWithFailedRuns_IsTheLatestWhoseLastRunFailed()
    {
        var backup = Job("Nightly backup", -1, JobRunStatus.Succeeded, failed: 1);
        var rebuild = Job("Index rebuild", -4, JobRunStatus.Failed, failed: 1);
        var purge = Job("Purge", -2, JobRunStatus.Failed, failed: 2);

        var thing = OverviewTargets.FailedJob([backup, rebuild, purge]);

        Assert.Equal(new ThingId(ThingKinds.Job, "production", JobIds.Encode(purge.Job)), thing);
    }

    [Fact]
    public void FailedJob_NoFailedRuns_IsNone()
    {
        Assert.Null(OverviewTargets.FailedJob([Job("Nightly backup", -1, JobRunStatus.Succeeded, failed: 0)]));
    }

    [Fact]
    public void WorstAlert_CriticalOpenedAfterAWarning_IsTheCriticalsThing()
    {
        AlertState[] open =
        [
            Alert(AlertSubject.Host("web-01", "/"), AlertSeverity.Warning, -30),
            Alert(AlertSubject.Service("payments"), AlertSeverity.Critical, -10),
            Alert(AlertSubject.Service("orders"), AlertSeverity.Critical, -5),
        ];

        Assert.Equal(new ThingId(ThingKinds.Service, "production", "payments"), OverviewTargets.WorstAlert(open, []));
    }

    [Fact]
    public void WorstAlert_WorstHasNoPage_IsTheNextWorstThing()
    {
        AlertState[] open =
        [
            Alert(new AlertSubject(AlertBlockKind.Container, "shop-api", null), AlertSeverity.Critical, -30),
            Alert(AlertSubject.Host("web-01", "/"), AlertSeverity.Warning, -10),
        ];

        Assert.Equal(new ThingId(ThingKinds.Host, "", "web-01"), OverviewTargets.WorstAlert(open, []));
    }

    [Fact]
    public void WorstAlert_NoneOpen_IsNone()
    {
        Assert.Null(OverviewTargets.WorstAlert([], []));
    }

    private static ServiceItemResponse Service(
        string name,
        BlockHealth health,
        double? requestsPerMinute = null,
        double? errorRatio = null) => new(
        name,
        "production",
        health,
        false,
        requestsPerMinute,
        null,
        errorRatio,
        1,
        [],
        _end,
        []);

    private static HostItemResponse Host(string name, string kind, bool silent) => new(
        name,
        kind,
        null,
        null,
        BlockHealth.Ok,
        silent,
        null,
        null,
        null,
        [],
        0,
        _end);

    private static JobEntry Job(string name, int hours, JobRunStatus last, int failed)
    {
        var summary = new JobSummary(
            new JobKey(JobSource.Trace, "production", new TelemetryBlock(AlertBlockKind.Service, "billing"), name),
            failed + 1,
            1,
            failed,
            new JobDuration(_end.AddHours(hours), 30, last),
            [last],
            30,
            30,
            30,
            null);

        return new JobEntry(summary.Job, summary, null);
    }

    private static AlertState Alert(AlertSubject subject, AlertSeverity severity, int minutes) => new(
        Guid.CreateVersion7(),
        "error-rate",
        "production",
        subject,
        severity,
        0.2,
        0.2,
        0.05,
        TimeSpan.FromMinutes(5),
        _end.AddMinutes(minutes),
        _end.AddMinutes(minutes),
        null);
}
