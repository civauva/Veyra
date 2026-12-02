using Microsoft.Extensions.Options;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.Issues;
using Veyra.Core.Jobs;
using Veyra.Core.Telemetry;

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
internal sealed class DigestBuilder(
    AlertStore alerts,
    IssueStore issues,
    IOptionsMonitor<AlertingOptions> options,
    IJobRuns? jobs = null,
    ILogStorageUsage? logs = null,
    IIngestCounts? ingest = null)
{
    /// <summary>The most open alerts the digest names.</summary>
    public const int LongestOpen = 3;

    /// <summary>The most issues the digest reads; it names the busiest and counts the rest.</summary>
    public const int BusiestIssues = 20;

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

        return new DigestFacts(week, counts, open, runs, usage, arrived);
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
