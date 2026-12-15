using Veyra.Alerting.AgentLoss;
using Veyra.Alerting.AgentOutdated;
using Veyra.Alerting.Catalog;
using Veyra.Alerting.Issues;
using Veyra.Alerting.Jobs;
using Veyra.Alerting.LogRules;
using Veyra.Alerting.MetricRules;
using Veyra.Alerting.NotReporting;
using Veyra.Alerting.NPlusOne;
using Veyra.Alerting.Uptime;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Alerts;

/// <summary>
/// The thresholds of one built-in rule as the installation sets them, in the rule's unit. A rule has up to three, one
/// per level (ADR 0061); a level it does not raise has none.
/// </summary>
/// <param name="Advice">Where advice is raised; <see langword="null"/> when the rule raises none.</param>
/// <param name="Warning">Where a warning is raised; <see langword="null"/> when the rule raises none.</param>
/// <param name="Critical">Where a critical alert is raised; <see langword="null"/> when the rule raises none.</param>
/// <param name="Clear">Where an alert at the rule's lowest level ends again.</param>
/// <param name="Window">The window the rule measures over.</param>
internal sealed record RuleSettings(double? Advice, double? Warning, double? Critical, double Clear, TimeSpan Window)
{
    /// <summary>Reads the thresholds of a rule from the Alerting settings.</summary>
    /// <param name="rule">The rule's name.</param>
    /// <param name="settings">The Alerting settings.</param>
    /// <returns>The thresholds; the error-rate rule's for an unknown name.</returns>
    public static RuleSettings For(string rule, AlertingOptions settings)
    {
        ArgumentNullException.ThrowIfNull(settings);

        return rule switch
        {
            AlertRules.DiskSpace => new(
                null,
                settings.DiskSpace.WarningRatio,
                settings.DiskSpace.CriticalRatio,
                settings.DiskSpace.WarningRatio - settings.DiskSpace.ClearMargin,
                DiskSpaceRule.Window),
            AlertRules.DiskFilling => new(
                settings.DiskFilling.AdviceDays,
                settings.DiskFilling.WarningDays,
                settings.DiskFilling.CriticalDays,
                settings.DiskFilling.AdviceDays * settings.DiskFilling.ClearFactor,
                DiskFillingRule.Window),
            AlertRules.LatencyP95 => new(
                null,
                settings.Latency.WarningSeconds,
                settings.Latency.CriticalSeconds,
                settings.Latency.WarningSeconds * settings.Latency.ClearFactor,
                LatencyRule.Window),
            AlertRules.ContainerRestarts => new(
                null,
                settings.ContainerRestarts.WarningRestarts,
                settings.ContainerRestarts.CriticalRestarts,
                0,
                ContainerRestartsRule.Window),
            AlertRules.ContainerMemory => new(
                null,
                settings.ContainerMemory.WarningRatio,
                settings.ContainerMemory.CriticalRatio,
                settings.ContainerMemory.WarningRatio - settings.ContainerMemory.ClearMargin,
                ContainerMemoryRule.Window),
            AlertRules.DatabaseBlocking => new(
                null,
                settings.DatabaseBlocking.WarningSessions,
                settings.DatabaseBlocking.CriticalSessions,
                0,
                DatabaseBlockingRule.Window),

            // A deadlock is a warning only: the server already ended it by choosing a victim.
            AlertRules.DatabaseDeadlocks => new(
                null,
                settings.DatabaseDeadlocks.WarningDeadlocks,
                null,
                0,
                DatabaseDeadlocksRule.Window),

            // A long query is advice first, and a warning when it keeps running; it holds nothing up by itself.
            AlertRules.DatabaseLongQuery => new(
                settings.DatabaseLongQuery.AdviceMinutes * 60,
                settings.DatabaseLongQuery.WarningMinutes * 60,
                null,
                settings.DatabaseLongQuery.AdviceMinutes * 60,
                DatabaseLongQueryRule.Window),
            AlertRules.DatabaseBackupAge => new(
                null,
                settings.DatabaseBackupAge.WarningHours * 3600,
                settings.DatabaseBackupAge.CriticalHours * 3600,
                settings.DatabaseBackupAge.WarningHours * 3600,
                DatabaseBackupAgeRule.Window),

            // A failed run is a warning only; the next run that succeeds clears it.
            AlertRules.DatabaseAgentJob => new(null, 1, null, 1, DatabaseAgentJobRule.Window),

            // One lost line is a warning; the alert closes once a window passes without one.
            AlertRules.AgentLoss => new(null, 1, null, 1, AgentLossRule.Window),

            // Minutes without a figure: a warning when the server refuses the agent, critical otherwise (VEY-249).
            AlertRules.NotReporting => new(
                null,
                NotReportingRule.OpenAfter.TotalMinutes,
                NotReportingRule.OpenAfter.TotalMinutes,
                NotReportingRule.ClearWithin.TotalMinutes,
                NotReportingRule.OpenAfter),

            // Only advice, from one release behind: an older agent keeps reading.
            AlertRules.AgentOutdated => new(1, null, null, 1, AgentOutdatedRule.Window),

            // Down is critical at once, in seconds down; the alert closes when the check is up.
            AlertRules.UptimeDown => new(null, null, 0, 0, UptimeAlertRules.DownWindow),

            // Days left: fewer is worse, as for a disk filling.
            AlertRules.CertificateExpiry => new(
                settings.CertificateExpiry.AdviceDays,
                settings.CertificateExpiry.WarningDays,
                settings.CertificateExpiry.CriticalDays,
                settings.CertificateExpiry.AdviceDays,
                UptimeAlertRules.CertificateWindow),

            // Only advice: an N+1 slows a route down, it does not take it down.
            AlertRules.NPlusOne => new(
                settings.NPlusOne.Calls,
                null,
                null,
                settings.NPlusOne.Calls,
                NPlusOneRule.Window),

            // A new or regressed issue is a warning; the alert closes with the issue, or after a day.
            AlertRules.NewIssue => new(null, 1, null, 1, IssueRule.Window),

            // A failed run is a warning only, as for a SQL Agent job; the next run that succeeds clears it.
            AlertRules.JobFailed => new(null, 1, null, 1, JobFailedRule.Window),

            AlertRules.DatabaseConnections => new(
                null,
                settings.DatabaseConnections.WarningRatio,
                settings.DatabaseConnections.CriticalRatio,
                settings.DatabaseConnections.WarningRatio - settings.DatabaseConnections.ClearMargin,
                DatabaseConnectionsRule.Window),
            AlertRules.DatabaseWraparound => new(
                null,
                settings.DatabaseWraparound.WarningRatio,
                settings.DatabaseWraparound.CriticalRatio,
                settings.DatabaseWraparound.ClearRatio,
                DatabaseWraparoundRule.Window),
            _ when RuleCatalog.Find(rule) is { } catalog => Catalog(catalog, settings),

            // A rule on a log query raises its one level at its own count (ADR 0060), and clears below it.
            _ when LogRuleTitles.Find(rule) is { } log => new(
                log.Severity == AlertSeverity.Advice ? log.Threshold : null,
                log.Severity == AlertSeverity.Warning ? log.Threshold : null,
                log.Severity == AlertSeverity.Critical ? log.Threshold : null,
                log.Threshold,
                log.Window),
            _ => new(
                null,
                settings.ErrorRate.WarningRatio,
                settings.ErrorRate.CriticalRatio,
                settings.ErrorRate.WarningRatio / 2,
                settings.ErrorRate.Window),
        };
    }

    // A catalog rule raises and clears at its levels; one without a warning level uses its critical level for both.
    private static RuleSettings Catalog(CatalogRule rule, AlertingOptions settings)
    {
        var (warning, critical) = RuleCatalog.Levels(rule, settings);

        return new RuleSettings(
            null,
            warning,
            critical,
            warning ?? critical,
            TimeSpan.FromMinutes(RuleCatalog.HoldMinutes(rule, settings)));
    }
}
