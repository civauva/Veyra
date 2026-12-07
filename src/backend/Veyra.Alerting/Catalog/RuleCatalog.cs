namespace Veyra.Alerting.Catalog;

/// <summary>
/// The built-in catalog rules for database servers (ADR 0020), in the order screens list them, and their settings as
/// the installation has them.
/// </summary>
internal static class RuleCatalog
{
    /// <summary>The section of the Alerting settings that holds the catalog rules.</summary>
    public const string Section = "Catalog";

    /// <summary>Every catalog rule.</summary>
    public static readonly IReadOnlyList<CatalogRule> All =
    [
        new(
            "db-head-blocker",
            "HeadBlocker",
            "head-blocker-seconds",
            "Head blocker",
            "Requests waiting behind another session, judged by the longest wait. Clears when nothing waits.",
            MeasureUnit.Seconds,
            null,
            DefaultWarning: 60,
            DefaultCritical: 300,
            "minutes",
            60,
            "{server}: requests have waited {value} behind another session",
            "{server}: nothing waits behind another session",
            "Waited:"),
        new(
            "db-open-transaction",
            "OpenTransaction",
            "open-transaction-seconds",
            "Open transaction",
            "A session that holds a transaction open without running anything: it keeps its locks, and the log "
            + "cannot be reused past it.",
            MeasureUnit.Seconds,
            null,
            DefaultWarning: 600,
            DefaultCritical: 1800,
            "minutes",
            60,
            "{server}: a transaction has been open for {value}",
            "{server}: no transaction is left open for long",
            "Open for:"),
        new(
            "db-tempdb-session",
            "TempdbSession",
            "tempdb-session-share",
            "Session filling tempdb",
            "The largest share of tempdb one session holds. When tempdb is full, every database's queries fail.",
            MeasureUnit.Ratio,
            null,
            DefaultWarning: 0.25,
            DefaultCritical: 0.5,
            "%",
            1,
            "{server}: one session holds {value} of tempdb",
            "{server}: no session holds much of tempdb",
            "Holds:"),
        new(
            "db-plan-regression",
            "PlanRegression",
            "plan-regression-factor",
            "Plan regression",
            "How many times slower a statement runs on its newest plan than on its best one, over the last hour, for "
            + "statements that ran at least 5 times on each.",
            MeasureUnit.Count,
            "time",
            DefaultWarning: 3,
            DefaultCritical: 10,
            "times",
            1,
            "{server}: a statement runs {value} slower on its newest plan",
            "{server}: no statement runs much slower on a new plan",
            "Slower:"),
        new(
            "db-offline",
            "DatabaseOffline",
            "database-offline",
            "Database not online",
            "A database that is not online: restoring, recovering, suspect, offline, or in emergency.",
            MeasureUnit.Flag,
            null,
            DefaultWarning: null,
            DefaultCritical: 1,
            "",
            1,
            "{server}: {part} is not online",
            "{server}: {part} is online again",
            "Online:",
            "Database:"),
        new(
            "db-log-full",
            "LogFull",
            "log-used-ratio",
            "Log filling",
            "The share of a database's log in use. A full log stops every change to the database.",
            MeasureUnit.Ratio,
            null,
            DefaultWarning: 0.8,
            DefaultCritical: 0.95,
            "%",
            1,
            "{server}: the log of {part} is {value} in use",
            "{server}: the log of {part} has room again",
            "In use:",
            "Database:"),
        new(
            "db-vlf-count",
            "VirtualLogFiles",
            "vlf-count",
            "Virtual log files",
            "Virtual log files of a database's log. Too many slow down start-up, restores, and replication.",
            MeasureUnit.Count,
            "virtual log file",
            DefaultWarning: 1000,
            DefaultCritical: 10000,
            "files",
            1,
            "{server}: the log of {part} has {value}",
            "{server}: the log of {part} has few virtual log files again",
            "Virtual log files:",
            "Database:"),
        new(
            "db-volume-space",
            "VolumeSpace",
            "volume-used-ratio",
            "Database volume space",
            "The share of a volume in use that holds database files, read through SQL Server without an agent on its "
            + "machine.",
            MeasureUnit.Ratio,
            null,
            DefaultWarning: 0.85,
            DefaultCritical: 0.95,
            "%",
            1,
            "{server}: volume {part} is {value} full",
            "{server}: volume {part} has room again",
            "In use:",
            "Volume:"),
        new(
            "db-log-backup-age",
            "LogBackupAge",
            "log-backup-age",
            "Log backup age",
            "Time since a database in full or bulk-logged recovery had a log backup: the data a restore would lose.",
            MeasureUnit.Seconds,
            null,
            DefaultWarning: 3600,
            DefaultCritical: 14400,
            "minutes",
            60,
            "{server}: {part} has had no log backup for {value}",
            "{server}: {part} has a new log backup",
            "Last log backup:",
            "Database:"),
        new(
            "db-log-chain",
            "LogChain",
            "log-chain-broken",
            "Broken log chain",
            "A gap between log backups since the last full backup: a restore cannot get past it.",
            MeasureUnit.Flag,
            null,
            DefaultWarning: null,
            DefaultCritical: 1,
            "",
            1,
            "{server}: the log backups of {part} have a gap",
            "{server}: the log chain of {part} is whole again",
            "Gap:",
            "Database:"),
        new(
            "db-checkdb-age",
            "CheckdbAge",
            "checkdb-age",
            "Integrity check age",
            "Time since a database's last good DBCC CHECKDB, or since its creation when it never had one.",
            MeasureUnit.Seconds,
            null,
            DefaultWarning: 8 * 86400,
            DefaultCritical: 15 * 86400,
            "days",
            86400,
            "{server}: {part} has had no good integrity check for {value}",
            "{server}: {part} passed an integrity check",
            "Last good check:",
            "Database:"),
        new(
            "db-damaged-pages",
            "DamagedPages",
            "damaged-pages",
            "Damaged pages",
            "Pages SQL Server found damaged (msdb.dbo.suspect_pages), not yet repaired. Any one is critical.",
            MeasureUnit.Count,
            "damaged page",
            DefaultWarning: null,
            DefaultCritical: 1,
            "pages",
            1,
            "{server}: {part} has {value}",
            "{server}: {part} has no damaged page left",
            "Damaged:",
            "Database:"),
        new(
            "db-cpu",
            "Cpu",
            "cpu-ratio",
            "SQL Server CPU",
            "The share of the machine's CPU SQL Server uses.",
            MeasureUnit.Ratio,
            null,
            DefaultWarning: 0.8,
            DefaultCritical: 0.95,
            "%",
            1,
            "{server}: SQL Server uses {value} of the CPU",
            "{server}: SQL Server's CPU is back down",
            "CPU:"),
        new(
            "db-cpu-other",
            "CpuOther",
            "cpu-other-ratio",
            "CPU taken by others",
            "The share of the machine's CPU other processes take from SQL Server.",
            MeasureUnit.Ratio,
            null,
            DefaultWarning: 0.25,
            DefaultCritical: 0.5,
            "%",
            1,
            "{server}: other processes take {value} of the CPU",
            "{server}: other processes leave SQL Server the CPU again",
            "Others:"),
        new(
            "db-workers",
            "Workers",
            "workers-ratio",
            "Worker threads",
            "The share of SQL Server's worker threads in use. When none is left, new work cannot start.",
            MeasureUnit.Ratio,
            null,
            DefaultWarning: 0.8,
            DefaultCritical: 0.95,
            "%",
            1,
            "{server}: {value} of worker threads are in use",
            "{server}: worker threads are free again",
            "In use:"),
        new(
            "db-grants-pending",
            "GrantsPending",
            "grants-pending",
            "Memory grants waiting",
            "Requests waiting for memory to run.",
            MeasureUnit.Count,
            "request",
            DefaultWarning: 1,
            DefaultCritical: 5,
            "requests",
            1,
            "{server}: {value} wait for memory",
            "{server}: no request waits for memory",
            "Waiting:"),
        new(
            "db-os-memory-low",
            "OsMemoryLow",
            "os-memory-low",
            "Machine low on memory",
            "Windows or Linux signals that the machine is low on memory.",
            MeasureUnit.Flag,
            null,
            DefaultWarning: null,
            DefaultCritical: 1,
            "",
            1,
            "{server}: the machine is low on memory",
            "{server}: the machine has memory again",
            "Low:",
            DefaultHoldMinutes: 5),
        new(
            "db-memory-dump",
            "MemoryDump",
            "memory-dumps",
            "Memory dump",
            "SQL Server wrote a memory dump in the last day, after a serious internal error.",
            MeasureUnit.Count,
            "memory dump",
            DefaultWarning: null,
            DefaultCritical: 1,
            "dumps",
            1,
            "{server}: SQL Server wrote {value} in the last day",
            "{server}: no memory dump in the last day",
            "Dumps:"),
        new(
            "db-agent-stopped",
            "AgentStopped",
            "agent-stopped",
            "SQL Server Agent stopped",
            "The SQL Server Agent service does not run, so no job runs: no backups, no maintenance.",
            MeasureUnit.Flag,
            null,
            DefaultWarning: null,
            DefaultCritical: 1,
            "",
            1,
            "{server}: SQL Server Agent is not running",
            "{server}: SQL Server Agent runs again",
            "Stopped:"),
        new(
            "db-restart",
            "Restart",
            "restarted",
            "Restart",
            "SQL Server started in the last 15 minutes.",
            MeasureUnit.Flag,
            null,
            DefaultWarning: null,
            DefaultCritical: 1,
            "",
            1,
            "{server}: SQL Server restarted",
            "{server}: SQL Server has run for 15 minutes",
            "Restarted:"),
        new(
            "db-unsupported",
            "Unsupported",
            "unsupported",
            "Version out of support",
            "The SQL Server version is past Microsoft's end of extended support: no more security fixes.",
            MeasureUnit.Flag,
            null,
            DefaultWarning: null,
            DefaultCritical: 1,
            "",
            1,
            "{server}: this SQL Server version is out of support",
            "{server}: the version is supported",
            "Out of support:"),
        new(
            "db-job-overrun",
            "JobOverrun",
            "job-overrun",
            "Job running long",
            "How many times its usual duration a running SQL Server Agent job has taken, once it has run 5 minutes.",
            MeasureUnit.Count,
            "time",
            DefaultWarning: 2,
            DefaultCritical: 4,
            "times",
            1,
            "{server}: SQL Agent job {part} has run {value} its usual duration",
            "{server}: SQL Agent job {part} finished",
            "Usual duration:",
            "Job:"),
        new(
            "db-job-late",
            "JobLate",
            "job-late",
            "Job did not run",
            "A SQL Server Agent job that has not started 15 minutes after its scheduled time.",
            MeasureUnit.Flag,
            null,
            DefaultWarning: null,
            DefaultCritical: 1,
            "",
            1,
            "{server}: SQL Agent job {part} did not run when scheduled",
            "{server}: SQL Agent job {part} ran",
            "Late:",
            "Job:"),
        new(
            "db-severe-error",
            "SevereError",
            "severe-errors",
            "Severe error",
            "Errors of severity 20 and above, and errors 823, 824, and 825 about damaged pages, "
            + "in the last 15 minutes.",
            MeasureUnit.Count,
            "error",
            DefaultWarning: null,
            DefaultCritical: 1,
            "errors",
            1,
            "{server}: {value} in the last 15 minutes",
            "{server}: no severe error for 15 minutes",
            "Errors:"),
        new(
            "db-memory-error",
            "MemoryError",
            "memory-errors",
            "Memory error",
            "Errors about memory SQL Server recorded in the last 15 minutes, such as 701.",
            MeasureUnit.Count,
            "memory error",
            DefaultWarning: null,
            DefaultCritical: 1,
            "errors",
            1,
            "{server}: {value} in the last 15 minutes",
            "{server}: no memory error for 15 minutes",
            "Errors:"),
        new(
            "db-login-failures",
            "LoginFailures",
            "login-failures",
            "Failed logins",
            "Failed logins and permission checks system_health recorded in the last 15 minutes. The Veyra agent's own "
            + "logins do not count.",
            MeasureUnit.Count,
            "failure",
            DefaultWarning: 10,
            DefaultCritical: 50,
            "failures",
            1,
            "{server}: {value} in the last 15 minutes",
            "{server}: logins succeed again",
            "Failures:"),
        new(
            "db-ag-unhealthy",
            "AvailabilityReplica",
            "ag-unhealthy",
            "Replica not healthy",
            "An Availability Group replica whose synchronization is not healthy.",
            MeasureUnit.Flag,
            null,
            DefaultWarning: null,
            DefaultCritical: 1,
            "",
            1,
            "{server}: replica {part} is not healthy",
            "{server}: replica {part} is healthy again",
            "Unhealthy:",
            "Replica:"),
        new(
            "db-ag-queue",
            "AvailabilityQueue",
            "ag-queue",
            "Replica falling behind",
            "Log a database's secondary replica has still to receive or redo: what a failover would lose or wait for.",
            MeasureUnit.Bytes,
            null,
            DefaultWarning: 100 * 1024 * 1024,
            DefaultCritical: 1024 * 1024 * 1024,
            "MB",
            1024 * 1024,
            "{server}: {part} has {value} to send or redo",
            "{server}: {part} has caught up",
            "Queue:",
            "Database:"),
        new(
            "db-ag-sync",
            "AvailabilitySync",
            "ag-not-synchronizing",
            "Database not synchronizing",
            "A database of an Availability Group that is not synchronizing or synchronized.",
            MeasureUnit.Flag,
            null,
            DefaultWarning: null,
            DefaultCritical: 1,
            "",
            1,
            "{server}: {part} is not synchronizing",
            "{server}: {part} synchronizes again",
            "Not synchronizing:",
            "Database:"),
        new(
            "db-ag-failover",
            "AvailabilityFailover",
            "ag-failover",
            "Failover",
            "An Availability Group's primary moved to or from this server in the last 15 minutes.",
            MeasureUnit.Flag,
            null,
            DefaultWarning: null,
            DefaultCritical: 1,
            "",
            1,
            "{server}: availability group {part} failed over",
            "{server}: availability group {part} has been steady for 15 minutes",
            "Failover:",
            "Group:"),
        new(
            "db-logshipping",
            "LogShipping",
            "logshipping-behind",
            "Log shipping behind",
            "A log-shipped database whose backup or restore is later than its own threshold.",
            MeasureUnit.Flag,
            null,
            DefaultWarning: null,
            DefaultCritical: 1,
            "",
            1,
            "{server}: log shipping of {part} is behind",
            "{server}: log shipping of {part} caught up",
            "Behind:",
            "Database:"),
    ];

    private static readonly Dictionary<string, CatalogRule> _byId = All.ToDictionary(rule => rule.Id);

    /// <summary>Finds a catalog rule by its name.</summary>
    /// <param name="id">The rule's name, such as <c>db-head-blocker</c>.</param>
    /// <returns>The rule, or <see langword="null"/> when it is not a catalog rule.</returns>
    public static CatalogRule? Find(string id) => _byId.GetValueOrDefault(id);

    /// <summary>Whether a catalog rule runs.</summary>
    /// <param name="rule">The rule.</param>
    /// <param name="settings">The Alerting settings.</param>
    /// <returns><see langword="true"/> unless switched off.</returns>
    public static bool Enabled(CatalogRule rule, AlertingOptions settings)
    {
        ArgumentNullException.ThrowIfNull(rule);
        ArgumentNullException.ThrowIfNull(settings);

        return Options(rule, settings)?.Enabled ?? true;
    }

    /// <summary>A catalog rule's warning and critical levels, in the measure's unit.</summary>
    /// <param name="rule">The rule.</param>
    /// <param name="settings">The Alerting settings.</param>
    /// <returns>The levels; no warning level for rules without one.</returns>
    public static (double? Warning, double Critical) Levels(CatalogRule rule, AlertingOptions settings)
    {
        ArgumentNullException.ThrowIfNull(rule);
        ArgumentNullException.ThrowIfNull(settings);

        var options = Options(rule, settings);
        var warning = options?.Warning is { } setWarning ? setWarning * rule.SettingScale : rule.DefaultWarning;
        var critical = options?.Critical is { } setCritical ? setCritical * rule.SettingScale : rule.DefaultCritical;

        return (rule.DefaultWarning is null ? null : warning, critical);
    }

    /// <summary>The most minutes a rule can wait for its level to hold: the minutes the measures are read over.</summary>
    public const int MaxHoldMinutes = 15;

    /// <summary>
    /// How many minutes in a row a catalog rule's level must be reached before an alert opens; 0 for a rule without a
    /// hold, which judges the newest reading alone (VEY-106).
    /// </summary>
    /// <param name="rule">The rule.</param>
    /// <param name="settings">The Alerting settings.</param>
    /// <returns>The minutes, at most <see cref="MaxHoldMinutes"/>.</returns>
    public static int HoldMinutes(CatalogRule rule, AlertingOptions settings)
    {
        ArgumentNullException.ThrowIfNull(rule);
        ArgumentNullException.ThrowIfNull(settings);

        if (rule.DefaultHoldMinutes <= 0)
        {
            return 0;
        }

        return Math.Clamp(Options(rule, settings)?.HoldMinutes ?? rule.DefaultHoldMinutes, 1, MaxHoldMinutes);
    }

    private static CatalogRuleOptions? Options(CatalogRule rule, AlertingOptions settings) =>
        settings.Catalog.GetValueOrDefault(rule.Setting);
}
