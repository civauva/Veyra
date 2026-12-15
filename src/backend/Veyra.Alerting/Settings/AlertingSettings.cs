using System.Globalization;
using Microsoft.Extensions.Options;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.Catalog;
using Veyra.Alerting.Jobs;
using Veyra.Alerting.Notifications;
using Veyra.Core;
using Veyra.Core.Settings;

namespace Veyra.Alerting.Settings;

/// <summary>
/// The Alerting module's settings on the Settings screen: the built-in rules, how long resolved alerts are kept, the
/// email server, and how queued messages are sent (ADR 0017).
/// </summary>
/// <param name="rules">The rules <see cref="AlertingOptions"/> must meet.</param>
internal sealed class AlertingSettings(IEnumerable<IValidateOptions<AlertingOptions>> rules)
    : ModuleSettings<AlertingOptions>(VeyraOptionNames.Alerting, rules)
{
    private const string _prefix = VeyraOptionNames.Alerting + ":";

    // Every rule's runbook link sits under this, by the rule's name (ADR 0026).
    private const string _runbooks = _prefix + "Runbooks:";

    private static readonly AlertingOptions _defaults = new();

    // The built-in rules' names on the Runbooks card, by the rule; catalog rules bring their own.
    private static readonly Dictionary<string, string> _ruleLabels = new(StringComparer.Ordinal)
    {
        [AlertRules.ErrorRate] = "Error rate",
        [AlertRules.LatencyP95] = "Latency",
        [AlertRules.DiskSpace] = "Disk space",
        [AlertRules.DiskFilling] = "Disk filling",
        [AlertRules.ContainerRestarts] = "Container restarts",
        [AlertRules.ContainerMemory] = "Container memory",
        [AlertRules.AgentLoss] = "Agent losing telemetry",
        [AlertRules.AgentOutdated] = "Agent outdated",
        [AlertRules.NotReporting] = "Not reporting",
        [AlertRules.UptimeDown] = "Uptime check down",
        [AlertRules.CertificateExpiry] = "Certificate expiry",
        [AlertRules.NPlusOne] = "N+1 queries",
        [AlertRules.NewIssue] = "New and regressed issues",
        [AlertRules.JobFailed] = "Failed jobs",
        [AlertRules.DatabaseBlocking] = "Database blocking",
        [AlertRules.DatabaseDeadlocks] = "Deadlocks",
        [AlertRules.DatabaseLongQuery] = "Long query",
        [AlertRules.DatabaseBackupAge] = "Backup age",
        [AlertRules.DatabaseAgentJob] = "SQL Agent jobs",
        [AlertRules.DatabaseConnections] = "Database connections",
        [AlertRules.DatabaseWraparound] = "Transaction ID wraparound",
    };

    // What the Simple view leaves out: each rule keeps its switch and its levels; how it measures and clears,
    // how often rules run, and how queued messages are sent are for the Advanced view.
    private static readonly HashSet<string> _advanced =
    [
        _prefix + "ErrorRate:Window",
        _prefix + "ErrorRate:MinimumRecords",
        _prefix + "Latency:ClearFactor",
        _prefix + "Latency:MinimumRequests",
        _prefix + "DiskSpace:ClearMargin",
        _prefix + "DiskFilling:ClearFactor",
        _prefix + "ContainerMemory:ClearMargin",
        _prefix + "DatabaseConnections:ClearMargin",
        _prefix + "DatabaseWraparound:ClearRatio",
        _prefix + "DatabaseBackupAge:IgnoredDatabases",
        _prefix + "EvaluationInterval",
        _prefix + "HistoryDays",
        _prefix + "Notifications:DispatchInterval",
        _prefix + "Notifications:SendTimeout",
        _prefix + "Notifications:BatchSize",
        _prefix + "Incidents:GroupingMinutes",
        _prefix + "Incidents:QuietMinutes",
        _prefix + "MaxLogRules",
        _prefix + "NPlusOne:Calls",
        _prefix + "NPlusOne:Findings",
        _prefix + "Digest:Alerts",
        _prefix + "Digest:Issues",
        _prefix + "Digest:Speed",
        _prefix + "Digest:Infrastructure",
        _prefix + "Digest:Jobs",
        _prefix + "Digest:Usage",
    ];

    // The rule names people see, by the section of each rule's settings.
    private static readonly Dictionary<string, string> _ruleNames = new(StringComparer.Ordinal)
    {
        ["ErrorRate"] = "The error-rate rule",
        ["Latency"] = "The latency rule",
        ["DiskSpace"] = "The disk-space rule",
        ["DiskFilling"] = "The disk-filling rule",
        ["ContainerRestarts"] = "The container restart rule",
        ["ContainerMemory"] = "The container memory rule",
        ["DatabaseBlocking"] = "The database blocking rule",
        ["DatabaseDeadlocks"] = "The deadlock rule",
        ["DatabaseLongQuery"] = "The long-query rule",
        ["DatabaseBackupAge"] = "The backup-age rule",
        ["DatabaseAgentJob"] = "The SQL Agent job rule",
        ["DatabaseConnections"] = "The connections rule",
        ["DatabaseWraparound"] = "The wraparound rule",
        ["AgentLoss"] = "The agent telemetry rule",
        ["AgentOutdated"] = "The outdated-agent rule",
        ["NotReporting"] = "The not-reporting rule",
        ["UptimeDown"] = "The uptime rule",
        ["CertificateExpiry"] = "The certificate rule",
        ["NPlusOne"] = "The N+1 rule",
        ["NewIssue"] = "The issue rule",
        ["JobFailed"] = "The failed-job rule",
    };

    /// <inheritdoc />
    public override IReadOnlyList<SettingDefinition> Definitions { get; } = Build()
        .Select(definition => definition with
        {
            // Runbook links are set once, when an installation writes its runbooks, not tuned like a rule.
            Advanced = _advanced.Contains(definition.Key)
                || definition.Key.StartsWith(_runbooks, StringComparison.Ordinal),
            Rule = RuleOf(definition),
        })
        .ToList();

    /// <inheritdoc />
    public override Task<IReadOnlyList<SettingNote>> ReviewAsync(
        IReadOnlyList<SettingChange> changes,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(changes);

        var notes = new List<SettingNote>();

        foreach (var change in changes)
        {
            if (change.Key == _prefix + nameof(AlertingOptions.HistoryDays)
                && Whole(change.To) is { } to
                && to < (Whole(change.From) ?? _defaults.HistoryDays))
            {
                notes.Add(new SettingNote(
                    change.Key,
                    $"Resolved alerts older than {to} days are deleted at the next rule run and cannot be brought "
                    + $"back.",
                    Risky: true));
            }

            if (change.Key.EndsWith(":Enabled", StringComparison.Ordinal)
                && string.Equals(change.To, "false", StringComparison.OrdinalIgnoreCase)
                && RuleName(change.Key[_prefix.Length..^":Enabled".Length]) is { } rule)
            {
                notes.Add(new SettingNote(
                    change.Key,
                    $"{rule} opens no new alerts while it is off. Its open alerts stay until they clear.",
                    Risky: false));
            }
        }

        return Task.FromResult<IReadOnlyList<SettingNote>>(notes);
    }

    private static List<SettingDefinition> Build()
    {
        var errorRate = _defaults.ErrorRate;
        var diskSpace = _defaults.DiskSpace;
        var diskFilling = _defaults.DiskFilling;
        var latency = _defaults.Latency;
        var restarts = _defaults.ContainerRestarts;
        var containerMemory = _defaults.ContainerMemory;
        var blocking = _defaults.DatabaseBlocking;
        var deadlocks = _defaults.DatabaseDeadlocks;
        var longQuery = _defaults.DatabaseLongQuery;
        var backupAge = _defaults.DatabaseBackupAge;
        var connections = _defaults.DatabaseConnections;
        var wraparound = _defaults.DatabaseWraparound;
        var notifications = _defaults.Notifications;
        var smtp = notifications.Smtp;
        var digest = _defaults.Digest;

        return
        [
            Switch("ErrorRate", "Error rate", "Whether the error-rate rule runs."),
            Ratio(
                "ErrorRate:WarningRatio",
                "Error rate",
                "Warning from",
                "Share of a service's log records that are errors that raises a warning: it needs care within a "
                + "day.",
                errorRate.WarningRatio),
            Ratio(
                "ErrorRate:CriticalRatio",
                "Error rate",
                "Critical from",
                "Share of errors that raises a critical alert: act now, and channels are told.",
                errorRate.CriticalRatio),
            Duration(
                SettingSection.Rules,
                "ErrorRate:Window",
                "Error rate",
                "Measured over",
                "The window the share is measured over.",
                errorRate.Window,
                "min"),
            Whole(
                SettingSection.Rules,
                "ErrorRate:MinimumRecords",
                "Error rate",
                "At least",
                "Fewer records in the window never alert, so one failed request on a quiet service is not a storm.",
                errorRate.MinimumRecords,
                "records"),

            Switch("Latency", "Latency", "Whether the latency rule runs."),
            Number(
                SettingSection.Rules,
                "Latency:WarningSeconds",
                "Latency",
                "Warning from",
                "p95 of a service's requests over 5 minutes that raises a warning: it needs care within a day.",
                latency.WarningSeconds,
                "s"),
            Number(
                SettingSection.Rules,
                "Latency:CriticalSeconds",
                "Latency",
                "Critical from",
                "p95 that raises a critical alert: act now, and channels are told.",
                latency.CriticalSeconds,
                "s"),
            Ratio(
                "Latency:ClearFactor",
                "Latency",
                "Clears below",
                "An alert clears once the p95 is below this share of the level it crossed.",
                latency.ClearFactor,
                "% of the level"),
            Whole(
                SettingSection.Rules,
                "Latency:MinimumRequests",
                "Latency",
                "At least",
                "Fewer requests in 5 minutes never alert.",
                latency.MinimumRequests,
                "requests"),

            Switch("DiskSpace", "Disk space", "Whether the disk-space rule runs."),
            Ratio(
                "DiskSpace:WarningRatio",
                "Disk space",
                "Warning from",
                "Share of a disk in use that raises a warning: it needs care within a day.",
                diskSpace.WarningRatio),
            Ratio(
                "DiskSpace:CriticalRatio",
                "Disk space",
                "Critical from",
                "Share of a disk in use that raises a critical alert: act now, and channels are told.",
                diskSpace.CriticalRatio),
            Ratio(
                "DiskSpace:ClearMargin",
                "Disk space",
                "Clears",
                "An alert clears this many points below the level it crossed.",
                diskSpace.ClearMargin,
                "points below"),

            Switch("DiskFilling", "Disk filling", "Whether the disk-filling rule runs."),
            Number(
                SettingSection.Rules,
                "DiskFilling:AdviceDays",
                "Disk filling",
                "Advice within",
                "Days until full, at the last day's pace, that raise advice: a recommendation, never notified.",
                diskFilling.AdviceDays,
                "days"),
            Number(
                SettingSection.Rules,
                "DiskFilling:WarningDays",
                "Disk filling",
                "Warning within",
                "Days until full that raise a warning: it needs care within a day.",
                diskFilling.WarningDays,
                "days"),
            Number(
                SettingSection.Rules,
                "DiskFilling:CriticalDays",
                "Disk filling",
                "Critical within",
                "Days until full that raise a critical alert: act now, and channels are told.",
                diskFilling.CriticalDays,
                "days"),
            Number(
                SettingSection.Rules,
                "DiskFilling:ClearFactor",
                "Disk filling",
                "Clears beyond",
                "An alert eases or clears once the days until full are this many times the level it crossed.",
                diskFilling.ClearFactor,
                "× the level"),

            Switch("ContainerRestarts", "Container restarts", "Whether the restart rule for containers runs."),
            Whole(
                SettingSection.Rules,
                "ContainerRestarts:WarningRestarts",
                "Container restarts",
                "Warning from",
                "Restarts of a container in 15 minutes that raise a warning: it needs care within a day. It clears "
                + "after 15 minutes without one.",
                restarts.WarningRestarts,
                "restarts"),
            Whole(
                SettingSection.Rules,
                "ContainerRestarts:CriticalRestarts",
                "Container restarts",
                "Critical from",
                "Restarts in 15 minutes that raise a critical alert: act now, and channels are told.",
                restarts.CriticalRestarts,
                "restarts"),

            Switch("ContainerMemory", "Container memory", "Whether the memory rule for containers runs."),
            Ratio(
                "ContainerMemory:WarningRatio",
                "Container memory",
                "Warning from",
                "Share of its memory limit a container uses that raises a warning: it needs care within a day. "
                + "Without a limit, Docker counts "
                + "the host's memory.",
                containerMemory.WarningRatio),
            Ratio(
                "ContainerMemory:CriticalRatio",
                "Container memory",
                "Critical from",
                "Share of its memory limit in use that raises a critical alert: act now, and channels are told.",
                containerMemory.CriticalRatio),
            Ratio(
                "ContainerMemory:ClearMargin",
                "Container memory",
                "Clears",
                "An alert clears this many points below the level it crossed.",
                containerMemory.ClearMargin,
                "points below"),

            Switch("DatabaseBlocking", "Database blocking", "Whether the blocking rule for database servers runs."),
            Whole(
                SettingSection.Rules,
                "DatabaseBlocking:WarningSessions",
                "Database blocking",
                "Warning from",
                "Sessions blocked throughout 5 minutes that raise a warning: it needs care within a day. It clears "
                + "after 5 minutes without one.",
                blocking.WarningSessions,
                "sessions"),
            Whole(
                SettingSection.Rules,
                "DatabaseBlocking:CriticalSessions",
                "Database blocking",
                "Critical from",
                "Sessions blocked throughout 5 minutes that raise a critical alert: act now, and channels are told.",
                blocking.CriticalSessions,
                "sessions"),

            Switch("DatabaseDeadlocks", "Deadlocks", "Whether the deadlock rule for database servers runs."),
            Whole(
                SettingSection.Rules,
                "DatabaseDeadlocks:WarningDeadlocks",
                "Deadlocks",
                "Warning from",
                "Deadlocks in 15 minutes that raise a warning: it needs care within a day. A deadlock is never "
                + "critical, as the server already ended it. It clears after 30 minutes without one.",
                deadlocks.WarningDeadlocks,
                "deadlocks"),

            Switch("DatabaseLongQuery", "Long query", "Whether the long-query rule for databases runs."),
            Number(
                SettingSection.Rules,
                "DatabaseLongQuery:AdviceMinutes",
                "Long query",
                "Advice from",
                "How long a query has run that raises advice for its database: a recommendation, never notified.",
                longQuery.AdviceMinutes,
                "min"),
            Number(
                SettingSection.Rules,
                "DatabaseLongQuery:WarningMinutes",
                "Long query",
                "Warning from",
                "How long a query has run that raises a warning: it needs care within a day.",
                longQuery.WarningMinutes,
                "min"),

            Switch("DatabaseBackupAge", "Backup age", "Whether the backup-age rule for databases runs."),
            Number(
                SettingSection.Rules,
                "DatabaseBackupAge:WarningHours",
                "Backup age",
                "Warning from",
                "Hours since a database's last full backup that raise a warning: it needs care within a day. A new "
                + "backup clears it.",
                backupAge.WarningHours,
                "h"),
            Number(
                SettingSection.Rules,
                "DatabaseBackupAge:CriticalHours",
                "Backup age",
                "Critical from",
                "Hours since the last full backup that raise a critical alert: act now, and channels are told.",
                backupAge.CriticalHours,
                "h"),
            new SettingDefinition(
                _prefix + "DatabaseBackupAge:IgnoredDatabases",
                SettingSection.Rules,
                "Backup age",
                "Not backed up on purpose",
                "Databases the rule leaves alone, by name, separated by commas. Databases never backed up are left "
                + "alone anyway.",
                SettingKind.Text,
                backupAge.IgnoredDatabases)
            {
                Optional = true,
            },

            Switch("DatabaseAgentJob", "SQL Agent jobs", "Whether the rule for failed SQL Agent jobs runs."),

            Switch(
                "NPlusOne",
                "N+1 queries",
                "Whether the rule runs that raises advice when one request runs the same database statement many "
                + "times. It reads the traces of the 20 busiest services every 5 minutes, so it is off at first.") with
            {
                Default = "false",
            },
            Whole(
                SettingSection.Rules,
                "NPlusOne:Calls",
                "N+1 queries",
                "Calls in one request",
                "The calls of one statement in one request that count as an N+1.",
                _defaults.NPlusOne.Calls,
                "calls") with { Minimum = 2 },
            new SettingDefinition(
                $"{_prefix}NPlusOne:Findings",
                SettingSection.Rules,
                "N+1 queries",
                "Keep findings",
                "Whether the same reads keep each N+1 they find, with the rule on or off, so a service's screen says since "
                + "when it runs and whether it is gone. Off with the rule off too, the traces are not read.",
                SettingKind.Switch,
                "true"),

            Switch(
                "NewIssue",
                "New and regressed issues",
                "Whether the rule runs that raises a warning for an issue first seen in the last day, and for one that "
                + "came back after it was resolved."),

            Switch(
                "JobFailed",
                "Failed jobs",
                "Whether the rule runs that raises a warning when the latest run of a traced job failed. A later run "
                + "that succeeds clears it, and so do 30 days without a run. SQL Agent jobs have their own rule."),
            Whole(
                SettingSection.Rules,
                "JobFailed:FailuresInARow",
                "Failed jobs",
                "After failures in a row",
                "How many runs of a job must fail one after another before it alerts. More quiets a job that fails now "
                + "and then and recovers by itself, but you hear of a real failure that many runs later.",
                _defaults.JobFailed.FailuresInARow,
                "runs") with
            {
                // Said here as well as in Whole: a job alerts only after a run failed, so zero is refused on save.
                Minimum = 1,
                Maximum = JobFailedOptions.MostFailuresInARow,
            },

            Switch(
                "AgentLoss",
                "Agent losing telemetry",
                "Whether the rule runs that warns when a Veyra agent refuses or drops telemetry, so you need not read "
                + "the agent's own log."),
            Switch(
                "AgentOutdated",
                "Agent outdated",
                "Whether the rule runs that gives advice on an agent installed with an older Veyra, with the line that "
                + "updates it on its machine."),
            Switch(
                "NotReporting",
                "Not reporting",
                "Whether the rule runs that alerts when a database server or host has sent nothing for 5 minutes, "
                + "with the reason the Veyra agent gives. While one is silent, its other alerts stay open."),

            Switch(
                "UptimeDown",
                "Uptime checks",
                "Whether the rule runs that warns when an uptime check is down, and says so again when it is back up."),
            Switch(
                "CertificateExpiry",
                "Certificate expiry",
                "Whether the rule runs that warns before the certificate of an HTTPS uptime check expires."),
            Whole(
                SettingSection.Rules,
                "CertificateExpiry:AdviceDays",
                "Certificate expiry",
                "Advice within",
                "Days before a certificate expires that raise advice, time enough to plan its renewal: a "
                + "recommendation, never notified.",
                _defaults.CertificateExpiry.AdviceDays,
                "days"),
            Whole(
                SettingSection.Rules,
                "CertificateExpiry:WarningDays",
                "Certificate expiry",
                "Warning within",
                "Days before a certificate expires that raise a warning, time enough to renew it: it needs care "
                + "within a day.",
                _defaults.CertificateExpiry.WarningDays,
                "days"),
            Whole(
                SettingSection.Rules,
                "CertificateExpiry:CriticalDays",
                "Certificate expiry",
                "Critical within",
                "Days before it expires that raise a critical alert: act now, and channels are told. An expired "
                + "certificate is critical too.",
                _defaults.CertificateExpiry.CriticalDays,
                "days"),

            Switch(
                "DatabaseConnections",
                "Database connections",
                "Whether the connections rule for database servers runs. Only PostgreSQL says its maximum."),
            Ratio(
                "DatabaseConnections:WarningRatio",
                "Database connections",
                "Warning from",
                "Share of the server's maximum connections in use that raises a warning: it needs care within a day. "
                + "At the maximum, new connections are refused.",
                connections.WarningRatio),
            Ratio(
                "DatabaseConnections:CriticalRatio",
                "Database connections",
                "Critical from",
                "Share of the maximum connections in use that raises a critical alert: act now, and channels are "
                + "told.",
                connections.CriticalRatio),
            Ratio(
                "DatabaseConnections:ClearMargin",
                "Database connections",
                "Clears",
                "An alert clears this many points below the level it crossed.",
                connections.ClearMargin,
                "points below"),

            Switch(
                "DatabaseWraparound",
                "Transaction ID wraparound",
                "Whether the wraparound rule for PostgreSQL databases runs."),
            Ratio(
                "DatabaseWraparound:WarningRatio",
                "Transaction ID wraparound",
                "Warning from",
                "Age of a database's oldest transaction ID, of the limit of about 2.1 billion, that raises a warning: "
                + "it needs care within a day. "
                + "Near the limit PostgreSQL stops accepting writes until the database is vacuumed.",
                wraparound.WarningRatio),
            Ratio(
                "DatabaseWraparound:CriticalRatio",
                "Transaction ID wraparound",
                "Critical from",
                "Age of the oldest transaction ID, of the limit, that raises a critical alert: act now, and channels "
                + "are told.",
                wraparound.CriticalRatio),
            Ratio(
                "DatabaseWraparound:ClearRatio",
                "Transaction ID wraparound",
                "Clears below",
                "A warning clears once the age falls below this share of the limit, as a vacuum freezes old rows.",
                wraparound.ClearRatio),

            .. RuleCatalog.All.SelectMany(CatalogDefinitions),

            Duration(
                SettingSection.Rules,
                "EvaluationInterval",
                "Checking",
                "Check the rules every",
                "How often every rule runs.",
                _defaults.EvaluationInterval,
                "s"),
            Whole(
                SettingSection.Rules,
                "HistoryDays",
                "Checking",
                "Keep resolved alerts",
                "Resolved alerts older than this are deleted.",
                _defaults.HistoryDays,
                "days") with { Effect = SettingEffect.DeletesData, Maximum = 3650 },
            Whole(
                SettingSection.Rules,
                "MaxLogRules",
                "Checking",
                "Rules on log queries, at most",
                "Each rule on a log query is matched against every line as it is written, so their number is bound. "
                + "A new rule past it is refused.",
                _defaults.MaxLogRules,
                "rules") with { Maximum = 1000 },

            Whole(
                SettingSection.Rules,
                "Incidents:GroupingMinutes",
                "Incidents",
                "Group alerts within",
                "An alert joins an open incident when a related block, the same one, its host, or what runs on it, "
                + "had an alert open this close before. Otherwise it opens an incident of its own.",
                _defaults.Incidents.GroupingMinutes,
                "min") with { Maximum = 1440 },
            Whole(
                SettingSection.Rules,
                "Incidents:QuietMinutes",
                "Incidents",
                "Resolve after quiet for",
                "When the last alert of an incident ends, the incident waits this long before it resolves. A related "
                + "alert that opens meanwhile joins it again, so a flapping disk is one incident and one email thread. "
                + "0 resolves it with its last alert.",
                _defaults.Incidents.QuietMinutes,
                "min") with { Minimum = 0, Maximum = 60 },

            .. AlertRules.All.Select(Runbook),

            Text(
                SettingSection.Email,
                "Notifications:Smtp:Host",
                "Email server",
                "Server",
                "The SMTP server every email channel sends through. Without one, email channels cannot send.",
                smtp.Host,
                "VEYRA_SMTP_HOST"),
            Whole(
                SettingSection.Email,
                "Notifications:Smtp:Port",
                "Email server",
                "Port",
                "Usually 587 with STARTTLS or 465 with TLS from the start.",
                smtp.Port,
                null) with { Maximum = 65535, EnvironmentVariable = "VEYRA_SMTP_PORT" },
            new SettingDefinition(
                _prefix + "Notifications:Smtp:Security",
                SettingSection.Email,
                "Email server",
                "Security",
                "Auto picks TLS for port 465 and STARTTLS when the server offers it.",
                SettingKind.Choice,
                smtp.Security.ToString())
            {
                Choices = Enum.GetNames<SmtpSecurity>(),
                EnvironmentVariable = "VEYRA_SMTP_SECURITY",
            },
            Text(
                SettingSection.Email,
                "Notifications:Smtp:From",
                "Email server",
                "From",
                "The sender, such as Veyra <alerts@example.com>.",
                smtp.From,
                "VEYRA_SMTP_FROM"),
            Text(
                SettingSection.Email,
                "Notifications:Smtp:Username",
                "Email server",
                "User name",
                "Leave empty when the server needs no sign-in.",
                smtp.Username,
                "VEYRA_SMTP_USERNAME"),
            new SettingDefinition(
                _prefix + "Notifications:Smtp:Password",
                SettingSection.Email,
                "Email server",
                "Password",
                "Stored encrypted and never shown again.",
                SettingKind.Secret,
                null)
            {
                Optional = true,
                EnvironmentVariable = "VEYRA_SMTP_PASSWORD",
            },
            Text(
                SettingSection.Email,
                "PublicUrl",
                "Links",
                "Veyra's address",
                "Messages link to the alert with it, such as https://veyra.example.com.",
                _defaults.PublicUrl,
                "VEYRA_PUBLIC_URL"),

            Duration(
                SettingSection.Email,
                "Notifications:DispatchInterval",
                "Sending",
                "Send queued messages every",
                "How often the outbox is checked for messages to send.",
                notifications.DispatchInterval,
                "s"),
            Duration(
                SettingSection.Email,
                "Notifications:SendTimeout",
                "Sending",
                "Give up on a try after",
                "A try that takes longer counts as failed and is retried later.",
                notifications.SendTimeout,
                "s"),
            Whole(
                SettingSection.Email,
                "Notifications:BatchSize",
                "Sending",
                "Messages per round",
                "The most messages sent in one round.",
                notifications.BatchSize,
                "messages"),

            new SettingDefinition(
                _prefix + "Digest:Day",
                SettingSection.Email,
                "Weekly digest",
                "Day",
                "The day the weekly digest goes to the email channels that receive it. Choose them on Notifications.",
                SettingKind.Choice,
                digest.Day.ToString())
            {
                Choices = Enum.GetNames<DayOfWeek>(),
            },
            Whole(
                SettingSection.Email,
                "Digest:Hour",
                "Weekly digest",
                "Hour",
                "The hour it goes out, from 0 to 23. It covers the seven days before.",
                digest.Hour,
                null) with { Minimum = 0, Maximum = 23 },
            new SettingDefinition(
                _prefix + "Digest:TimeZone",
                SettingSection.Email,
                "Weekly digest",
                "Time zone",
                "The zone of the day and the hour, and of the times in it: UTC, or a name such as Europe/Berlin.",
                SettingKind.Text,
                digest.TimeZone),
            DigestBlock("Alerts", "Alerts", "The alerts raised and resolved per environment, and the longest open."),
            DigestBlock("Issues", "Issues", "The issues that began or came back, and the busiest of them."),
            DigestBlock(
                "Speed",
                "Speed",
                "The slowest services by p95 with each one's slowest route, and the N+1s that began or came back."),
            DigestBlock(
                "Infrastructure",
                "Hosts and databases",
                "The disks nearly full or filling, the databases whose last full backup is old, and what each database "
                    + "server waited on most."),
            DigestBlock("Jobs", "Job runs", "Each job's runs, the ones that failed first, and the SQL Agent jobs that ran late."),
            DigestBlock("Usage", "Veyra itself", "How much disk the logs use, and how much telemetry arrived."),
        ];
    }

    // A rule's runbook link: empty until the installation sets one, then opened by the incident's View runbook.
    private static SettingDefinition Runbook(string rule) => new(
        _runbooks + rule,
        SettingSection.Rules,
        "Runbooks",
        _ruleLabels.GetValueOrDefault(rule) ?? RuleCatalog.Find(rule)?.Name ?? rule,
        $"Your runbook for {rule} alerts, such as https://wiki.example.com/runbooks/{rule}. Without one, incidents "
        + "show Veyra's own guidance for the rule.",
        SettingKind.Text,
        null)
    {
        Optional = true,
    };

    // The alert rule a setting tunes, so a link from an alert can open just its settings: a catalog rule by its key,
    // a runbook by the rule its key names, a built-in rule by its card; null for every other setting.
    private static string? RuleOf(SettingDefinition definition)
    {
        if (definition.Section != SettingSection.Rules)
        {
            return null;
        }

        if (definition.Key.StartsWith(_runbooks, StringComparison.Ordinal))
        {
            return definition.Key[_runbooks.Length..];
        }

        var catalog = RuleCatalog.All.FirstOrDefault(rule => definition.Key.StartsWith(
            $"{_prefix}{RuleCatalog.Section}:{rule.Setting}:",
            StringComparison.Ordinal));

        if (catalog is not null)
        {
            return catalog.Id;
        }

        return _ruleLabels.FirstOrDefault(label => label.Value == definition.Group).Key;
    }

    // A built-in rule's name in sentences, by the section of its settings; catalog rules sit under Catalog.
    private static string? RuleName(string section) =>
        _ruleNames.GetValueOrDefault(section)
        ?? RuleCatalog.All
            .Where(rule => section == $"{RuleCatalog.Section}:{rule.Setting}")
            .Select(rule => $"The {rule.Name.ToLowerInvariant()} rule")
            .FirstOrDefault();

    // A catalog rule's switch and levels, in the unit the Settings screen shows (ADR 0020).
    private static IEnumerable<SettingDefinition> CatalogDefinitions(CatalogRule rule)
    {
        var section = $"{RuleCatalog.Section}:{rule.Setting}";

        yield return Switch(section, rule.Name, $"Whether the {rule.Name.ToLowerInvariant()} rule runs.");

        if (rule.DefaultHoldMinutes > 0)
        {
            var hold = Whole(
                SettingSection.Rules,
                $"{section}:HoldMinutes",
                rule.Name,
                "Held for",
                "How many minutes in a row it must last before an alert opens, so a moment that passes by itself "
                + "opens none.",
                rule.DefaultHoldMinutes,
                "min");

            // The measures are read over the last 15 minutes, so a longer hold could never be met.
            yield return hold with { Maximum = RuleCatalog.MaxHoldMinutes };
        }

        if (rule.Unit == MeasureUnit.Flag)
        {
            yield break;
        }

        var lower = rule.LowerIsWorse ? "at or below" : "from";

        if (rule.DefaultWarning is { } warning)
        {
            yield return Level(
                rule,
                $"{section}:Warning",
                "Warning from",
                $"{rule.Description} A warning {lower} this: it needs care within a day.",
                warning);
        }

        yield return Level(
            rule,
            $"{section}:Critical",
            "Critical from",
            $"A critical alert {lower} this: act now, and channels are told.",
            rule.DefaultCritical);
    }

    private static SettingDefinition Level(CatalogRule rule, string key, string label, string help, double value) =>
        rule.Unit == MeasureUnit.Ratio
            ? Ratio(key, rule.Name, label, help, value)
            : Number(
                SettingSection.Rules,
                key,
                rule.Name,
                label,
                help,
                value / rule.SettingScale,
                rule.SettingUnit);

    private static SettingDefinition Switch(string rule, string group, string help) => new(
        $"{_prefix}{rule}:Enabled",
        SettingSection.Rules,
        group,
        "On",
        help + " A rule switched off opens no new alerts.",
        SettingKind.Switch,
        "true");

    // A switch for one part of the weekly digest (ADR 0037).
    private static SettingDefinition DigestBlock(string key, string label, string help) => new(
        $"{_prefix}Digest:{key}",
        SettingSection.Email,
        "Weekly digest",
        label,
        help,
        SettingKind.Switch,
        "true");

    private static SettingDefinition Ratio(
        string key,
        string group,
        string label,
        string help,
        double value,
        string unit = "%") =>
        new(_prefix + key, SettingSection.Rules, group, label, help, SettingKind.Ratio, Invariant(value))
        {
            Unit = unit,
            Minimum = 0,
            Maximum = 100,
        };

    private static SettingDefinition Number(
        SettingSection section,
        string key,
        string group,
        string label,
        string help,
        double value,
        string unit) =>
        new(
            _prefix + key,
            section,
            group,
            label,
            help,
            SettingKind.Number,
            Invariant(value))
        { Unit = unit, Minimum = 0 };

    private static SettingDefinition Whole(
        SettingSection section,
        string key,
        string group,
        string label,
        string help,
        int value,
        string? unit) =>
        new(
            _prefix + key,
            section,
            group,
            label,
            help,
            SettingKind.WholeNumber,
            Invariant(value))
        { Unit = unit, Minimum = 1 };

    private static SettingDefinition Duration(
        SettingSection section,
        string key,
        string group,
        string label,
        string help,
        TimeSpan value,
        string unit) =>
        new(
            _prefix + key,
            section,
            group,
            label,
            help,
            SettingKind.Duration,
            value.ToString("c", CultureInfo.InvariantCulture))
        {
            Unit = unit,
            Minimum = 1,
        };

    private static SettingDefinition Text(
        SettingSection section,
        string key,
        string group,
        string label,
        string help,
        string? value,
        string variable) =>
        new(
            _prefix + key,
            section,
            group,
            label,
            help,
            SettingKind.Text,
            value)
        { Optional = true, EnvironmentVariable = variable };

    private static string Invariant(IFormattable value) => value.ToString(null, CultureInfo.InvariantCulture);

    private static int? Whole(string? value) =>
        int.TryParse(value, NumberStyles.Integer, CultureInfo.InvariantCulture, out var number) ? number : null;
}
