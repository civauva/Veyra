using Veyra.Alerting.Alerts;
using Veyra.Alerting.Api;
using Veyra.Alerting.Catalog;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Tests.Alerts;

public class AlertSummariesTests
{
    private static readonly DateTimeOffset _from = new(2026, 11, 1, 0, 0, 0, TimeSpan.Zero);
    private static readonly DateTimeOffset _now = new(2026, 11, 3, 7, 34, 0, TimeSpan.Zero);

    [Fact]
    public void Summarise_CountsOpenAlertsPerLevelResolvedAndTheMedian()
    {
        var spans = new[]
        {
            Span(AlertRules.ErrorRate, AlertSeverity.Critical, AlertSeverity.Critical, _now.AddMinutes(-36), null),
            Span(AlertRules.DiskFilling, AlertSeverity.Warning, AlertSeverity.Warning, _now.AddHours(-4), null),
            Span(AlertRules.NPlusOne, AlertSeverity.Advice, AlertSeverity.Advice, _now.AddHours(-2), null),
            Span(AlertRules.ErrorRate, AlertSeverity.Warning, AlertSeverity.Warning, _from.AddHours(3), 14),
            Span(AlertRules.LatencyP95, AlertSeverity.Warning, AlertSeverity.Critical, _from.AddHours(21), 25),
            Span(AlertRules.DiskSpace, AlertSeverity.Warning, AlertSeverity.Warning, _from.AddDays(1), 105),
        };

        var summary = AlertSummaries.Summarise(spans, _from, _now, new AlertingOptions());

        Assert.Equal(3, summary.Open);
        Assert.Equal((1, 1, 1), (summary.OpenCriticals, summary.OpenWarnings, summary.OpenAdvice));
        Assert.Equal(6, summary.Total);
        Assert.Equal(2, summary.Criticals);
        Assert.Equal(3, summary.Resolved);
        Assert.Equal(25 * 60, summary.MedianSeconds);
        Assert.Equal(
            [
                (AlertRules.ErrorRate, 2),
                (AlertRules.LatencyP95, 1),
                (AlertRules.NPlusOne, 1),
                (AlertRules.DiskSpace, 1),
                (AlertRules.DiskFilling, 1),
                (AlertRules.ContainerRestarts, 0),
                (AlertRules.ContainerMemory, 0),
                (AlertRules.NotReporting, 0),
                (AlertRules.AgentLoss, 0),
                (AlertRules.AgentOutdated, 0),
                (AlertRules.UptimeDown, 0),
                (AlertRules.CertificateExpiry, 0),
                (AlertRules.NewIssue, 0),
                (AlertRules.JobFailed, 0),
                (AlertRules.DatabaseBlocking, 0),
                (AlertRules.DatabaseDeadlocks, 0),
                (AlertRules.DatabaseLongQuery, 0),
                (AlertRules.DatabaseBackupAge, 0),
                (AlertRules.DatabaseAgentJob, 0),
                (AlertRules.DatabaseConnections, 0),
                (AlertRules.DatabaseWraparound, 0),
                .. RuleCatalog.All.Select(rule => (rule.Id, 0)),
            ],
            summary.Rules.Select(rule => (rule.Rule, rule.Count)));
    }

    [Fact]
    public void Summarise_Rules_SayHowManyOfTheirAlertsAreOpenNowAndHowBad()
    {
        // The rules' cards stress a rule with open alerts, by its worst open level (VEY-235).
        var spans = new[]
        {
            Span(AlertRules.ErrorRate, AlertSeverity.Critical, AlertSeverity.Critical, _now.AddMinutes(-36), null),
            Span(AlertRules.ErrorRate, AlertSeverity.Warning, AlertSeverity.Warning, _now.AddMinutes(-20), null),
            Span(AlertRules.ErrorRate, AlertSeverity.Warning, AlertSeverity.Warning, _from.AddHours(3), 14),
            Span(AlertRules.DiskFilling, AlertSeverity.Warning, AlertSeverity.Warning, _now.AddHours(-4), null),
            Span(AlertRules.DiskSpace, AlertSeverity.Warning, AlertSeverity.Warning, _from.AddDays(1), 105),
        };

        var rules = AlertSummaries.Summarise(spans, _from, _now, new AlertingOptions()).Rules
            .ToDictionary(rule => rule.Rule);

        Assert.Equal((3, 2, 1, 1), Open(rules[AlertRules.ErrorRate]));
        Assert.Equal((1, 1, 0, 1), Open(rules[AlertRules.DiskFilling]));
        Assert.Equal((1, 0, 0, 0), Open(rules[AlertRules.DiskSpace]));
        Assert.Equal((0, 0, 0, 0), Open(rules[AlertRules.LatencyP95]));

        static (int, int, int, int) Open(RuleCountResponse rule) =>
            (rule.Count, rule.Open, rule.OpenCritical, rule.OpenWarning);
    }

    [Fact]
    public void Summarise_ListsEachRuleWithItsSettings()
    {
        var options = new AlertingOptions();
        options.Latency.Enabled = false;
        options.DiskFilling.WarningDays = 10;
        options.DiskFilling.AdviceDays = 20;

        var summary = AlertSummaries.Summarise([], _from, _now, options);

        var latency = summary.Rules.Single(rule => rule.Rule == AlertRules.LatencyP95);
        var filling = summary.Rules.Single(rule => rule.Rule == AlertRules.DiskFilling);
        Assert.Equal(
            (false, 1.0, 3.0, 300),
            (latency.Enabled, latency.WarningThreshold, latency.CriticalThreshold, latency.WindowSeconds));
        Assert.Equal(
            (true, (double?)20, (double?)10, (double?)1, 86400),
            (
                filling.Enabled,
                filling.AdviceThreshold,
                filling.WarningThreshold,
                filling.CriticalThreshold,
                filling.WindowSeconds));
    }

    [Fact]
    public void Summarise_HasEveryDayWithItsCountAndWorstSeverity()
    {
        var spans = new[]
        {
            Span(AlertRules.ErrorRate, AlertSeverity.Warning, AlertSeverity.Warning, _from.AddHours(3), 14),
            Span(AlertRules.LatencyP95, AlertSeverity.Warning, AlertSeverity.Critical, _from.AddHours(21), 25),
            Span(AlertRules.ErrorRate, AlertSeverity.Critical, AlertSeverity.Critical, _now.AddMinutes(-36), null),
        };

        var summary = AlertSummaries.Summarise(spans, _from, _now, new AlertingOptions());

        Assert.Equal(
            [
                (new DateOnly(2026, 11, 1), 2, (AlertSeverity?)AlertSeverity.Critical),
                (new DateOnly(2026, 11, 2), 0, null),
                (new DateOnly(2026, 11, 3), 1, AlertSeverity.Critical),
            ],
            summary.Days.Select(day => (day.Date, day.Count, day.Worst)));
    }

    [Fact]
    public void Summarise_AlertOpenedBeforeThePeriod_CountsOnItsFirstDay()
    {
        var spans = new[]
        {
            Span(AlertRules.DiskSpace, AlertSeverity.Warning, AlertSeverity.Warning, _from.AddDays(-5), null),
        };

        var summary = AlertSummaries.Summarise(spans, _from, _now, new AlertingOptions());

        Assert.Equal(1, summary.Days[0].Count);
        Assert.Null(summary.MedianSeconds);
    }

    [Fact]
    public void Summarise_TimeZone_CountsEachAlertOnItsLocalDay()
    {
        var berlin = TimeZoneInfo.FindSystemTimeZoneById("Europe/Berlin");
        var from = new DateTimeOffset(2026, 10, 31, 23, 0, 0, TimeSpan.Zero);
        var spans = new[]
        {
            // 23:30 UTC on Nov 1 is 00:30 on Nov 2 in Berlin.
            Span(
                AlertRules.ErrorRate,
                AlertSeverity.Warning,
                AlertSeverity.Warning,
                new(2026, 11, 1, 23, 30, 0, TimeSpan.Zero),
                10),
        };

        var summary = AlertSummaries.Summarise(spans, from, _now, new AlertingOptions(), berlin);

        Assert.Equal(
            [(new DateOnly(2026, 11, 1), 0), (new DateOnly(2026, 11, 2), 1), (new DateOnly(2026, 11, 3), 0)],
            summary.Days.Select(day => (day.Date, day.Count)));
    }

    private static AlertSpan Span(
        string rule,
        AlertSeverity severity,
        AlertSeverity worst,
        DateTimeOffset openedAt,
        int? minutes) =>
        new(rule, severity, worst, openedAt, minutes is { } lasted ? openedAt.AddMinutes(lasted) : null);
}
