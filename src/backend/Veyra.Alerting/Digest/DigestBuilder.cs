using Microsoft.Extensions.Options;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.Issues;
using Veyra.Alerting.MetricRules;
using Veyra.Alerting.NPlusOne;
using Veyra.Core.Jobs;
using Veyra.Core.Metrics.Health;
using Veyra.Core.Telemetry;
using Veyra.Core.Topology;

namespace Veyra.Alerting.Digest;

/// <summary>
/// Gathers what the weekly digest tells (ADR 0037): the week's alerts and issues from this module, and through
/// <c>Veyra.Core</c> each job's runs and what Veyra keeps and received. A block switched off on Settings, or whose
/// source is not there, is left out.
/// </summary>
/// <param name="alerts">The alert store.</param>
/// <param name="issues">The issue store (VEY-123).</param>
/// <param name="options">The digest's settings, read on every build.</param>
/// <param name="jobs">The job runs (ADR 0027), when the Storage module is there.</param>
/// <param name="logs">How much the logs use, when the Storage module is there.</param>
/// <param name="ingest">How much telemetry arrived (ADR 0023), when the Storage module is there.</param>
/// <param name="nPlusOnes">The stored N+1 findings (ADR 0039).</param>
/// <param name="calls">The traced calls counted per minute (ADR 0043), when the Storage module is there.</param>
/// <param name="health">The hosts' disks and the database servers as they stand, when the Query module is there.</param>
internal sealed class DigestBuilder(
    AlertStore alerts,
    IssueStore issues,
    IOptionsMonitor<AlertingOptions> options,
    IJobRuns? jobs = null,
    ILogStorageUsage? logs = null,
    IIngestCounts? ingest = null,
    NPlusOneFindingStore? nPlusOnes = null,
    ICallCounts? calls = null,
    IMetricHealth? health = null)
{
    /// <summary>The most open alerts the digest names.</summary>
    public const int LongestOpen = 3;

    /// <summary>The most issues the digest reads; it names the busiest and counts the rest.</summary>
    public const int BusiestIssues = 20;

    /// <summary>How many services, N+1s, disks, and backups the Speed and Hosts and databases parts name.</summary>
    public const int Named = 5;

    /// <summary>A service needs this many traced requests in the week to count among the slowest.</summary>
    public const long LeastRequests = 100;

    /// <summary>A disk this full is named, whatever its pace.</summary>
    public const double FullRatio = 0.8;

    /// <summary>A disk that fills within this many days is named.</summary>
    public const double FillsWithinDays = 30;

    /// <summary>How many wait types the Hosts and databases part names per server.</summary>
    public const int WaitTypes = 3;

    /// <summary>A full backup older than this is named.</summary>
    public static readonly TimeSpan OldBackup = TimeSpan.FromDays(1);

    /// <summary>Reads the facts of a week.</summary>
    /// <param name="week">The week.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The facts.</returns>
    public async Task<DigestFacts> BuildAsync(DigestWeek week, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(week);

        var settings = options.CurrentValue.Digest;

        var counts = settings.Alerts ? await alerts.CountWeekAsync(week.From, week.To, cancellationToken) : null;
        var open = settings.Alerts
            ? await alerts.ListLongestOpenAsync(week.To, LongestOpen, cancellationToken)
            : [];
        var runs = settings.Jobs && jobs is not null
            ? await jobs.SummarizeAsync(new JobQuery(week.From, week.To), cancellationToken)
            : null;
        var usage = settings.Usage ? await UsageAsync(week, cancellationToken) : null;
        var arrived = settings.Issues
            ? await issues.ListNewAndRegressedAsync(week.From, week.To, BusiestIssues, cancellationToken)
            : null;

        var speed = settings.Speed ? await SpeedAsync(week, cancellationToken) : null;
        var infrastructure = settings.Infrastructure ? await InfrastructureAsync(week, cancellationToken) : null;

        // A SQL Agent job says when it is late; a traced job has no schedule, so it cannot be (VEY-123).
        var late = settings.Jobs && health is not null
            ? await health.ListLateJobsAsync(week.From, week.To, cancellationToken)
            : null;

        return new DigestFacts(week, counts, open, runs, usage, arrived, speed, infrastructure) { LateJobs = late };
    }

    // The slowest services by p95 over the week, each with the week before, from the traced calls; and the N+1s that
    // began or came back. Without the call counts or the findings, the part is left out.
    private async Task<DigestSpeed?> SpeedAsync(DigestWeek week, CancellationToken cancellationToken)
    {
        if (calls is null || nPlusOnes is null)
        {
            return null;
        }

        var span = week.To - week.From;
        var now = Inbound(await calls.ListAsync(week.From, week.To, null, cancellationToken));
        var before = Inbound(await calls.ListAsync(week.From - span, week.From, null, cancellationToken));
        var slowest = now
            .Where(entry => entry.Value.Requests >= LeastRequests && entry.Value.P95 is not null)
            .OrderByDescending(entry => entry.Value.P95)
            .Take(Named)
            .Select(entry => new DigestServiceSpeed(
                entry.Key.Service,
                entry.Key.Environment,
                entry.Value.P95!.Value,
                before.TryGetValue(entry.Key, out var last) ? last.P95 : null,
                entry.Value.Requests))
            .ToList();

        for (var index = 0; index < slowest.Count; index++)
        {
            slowest[index] = slowest[index] with
            {
                SlowestRoute = await SlowestRouteAsync(slowest[index], week, cancellationToken),
            };
        }

        return new DigestSpeed(slowest, await nPlusOnes.ListFoundInAsync(week.From, week.To, Named, cancellationToken));
    }

    // A slow service's slowest route with enough requests over the week, among all its routes, from the request
    // durations its SDK sends. One read per named service, so at most five.
    private async Task<DigestRoute?> SlowestRouteAsync(
        DigestServiceSpeed service,
        DigestWeek week,
        CancellationToken cancellationToken)
    {
        if (health is null)
        {
            return null;
        }

        var route = await health.ReadSlowestRouteAsync(
            service.Service,
            service.Environment,
            week.From,
            week.To,
            LeastRequests,
            cancellationToken);

        return route is null
            ? null
            : new DigestRoute(route.Method, route.Route, route.P95Seconds * 1_000, route.Requests);
    }

    // Each service's own requests over a window, by service and environment.
    private static Dictionary<(string Service, string? Environment), (long Requests, double? P95)> Inbound(
        IReadOnlyList<CallCount> counted) =>
        counted
            .Where(call => call.Kind == CallTargetKind.Inbound)
            .GroupBy(call => (call.Service, call.Environment))
            .ToDictionary(
                group => group.Key,
                group => (group.Sum(call => call.Calls), group.Max(call => call.P95Milliseconds)));

    // The disks nearly full or filling, and the databases whose last full backup is old, as they stand at the week's
    // end. A database the backup-age rule leaves out on purpose, such as tempdb, is left out here too.
    private async Task<DigestInfrastructure?> InfrastructureAsync(DigestWeek week, CancellationToken cancellationToken)
    {
        if (health is null)
        {
            return null;
        }

        var disks = (await health.ListDisksAsync(week.To, cancellationToken))
            .Where(disk => disk.Ratio >= FullRatio || disk.DaysUntilFull <= FillsWithinDays)
            .OrderBy(disk => disk.DaysUntilFull ?? double.MaxValue)
            .ThenByDescending(disk => disk.Ratio)
            .Take(Named)
            .ToList();
        var ignored = options.CurrentValue.DatabaseBackupAge;
        var backups = (await health.ListDatabasesAsync(week.To, cancellationToken))
            .SelectMany(server => server.Databases
                .Where(database => database.BackupAgeSeconds > OldBackup.TotalSeconds
                    && DatabaseBackupAgeRule.Judges(database.Name, ignored))
                .Select(database => new DigestBackup(
                    server.Server.Server ?? server.Server.Name,
                    server.Environment,
                    database.Name,
                    database.BackupAgeSeconds!.Value)))
            .OrderByDescending(backup => backup.AgeSeconds)
            .Take(Named)
            .ToList();

        var waits = (await health.ListTopWaitsAsync(week.From, week.To, WaitTypes, cancellationToken))
            .Take(Named)
            .ToList();

        return new DigestInfrastructure(disks, backups) { Waits = waits };
    }

    private async Task<DigestUsage?> UsageAsync(DigestWeek week, CancellationToken cancellationToken)
    {
        if (logs is null || ingest is null)
        {
            return null;
        }

        var stored = await logs.GetUsageAsync(cancellationToken);
        var received = await ingest.CountAsync(null, week.From, week.To, TimeSpan.FromDays(1), cancellationToken);

        long Sum(IngestSignal signal) => received.Where(count => count.Signal == signal).Sum(count => count.Count);

        return new DigestUsage(
            stored.UsedBytes,
            stored.BudgetBytes,
            Sum(IngestSignal.Logs),
            Sum(IngestSignal.Spans),
            Sum(IngestSignal.Points));
    }
}
