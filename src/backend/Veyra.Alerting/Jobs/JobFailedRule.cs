using Veyra.Core.Alerts;
using Veyra.Core.Jobs;

namespace Veyra.Alerting.Jobs;

/// <summary>
/// Decides whether a traced job's alert is open, from how its newest finished runs ended (ADR 0059). Pure logic, tested
/// without a database.
/// </summary>
/// <remarks>
/// The alert follows the job's own runs rather than a time window: a job runs on its own schedule, every minute or once
/// a week, so only a later run that succeeds shows it works again. A job is its service and name in an environment, so
/// the replicas of a service that run it are one job, and its runs are ordered by when they ended.
/// </remarks>
internal static class JobFailedRule
{
    /// <summary>
    /// The window of runs the rule reads, by when they started. A run is stored once its root span arrives, at its
    /// end, so the window must hold the longest run that is judged; a day holds the nightly jobs.
    /// </summary>
    public static readonly TimeSpan Window = TimeSpan.FromDays(1);

    /// <summary>
    /// How long a job with an open alert may go without any run before the alert closes: the 30 days its runs are kept
    /// (ADR 0027). A job that was renamed or removed then stops lighting its service.
    /// </summary>
    public static readonly TimeSpan Vanished = TimeSpan.FromDays(30);

    /// <summary>Decides the job's alert from how its newest finished runs ended.</summary>
    /// <param name="outcome">The job's newest finished runs, newest first, and whether it ran in the 30 days.</param>
    /// <param name="failuresInARow">How many newest runs must have failed before an alert opens; at least one.</param>
    /// <param name="open">Whether the job's alert is open.</param>
    /// <returns>
    /// A caution while the newest run failed: from the given number of failures in a row, or from one while the alert
    /// is open. A close once a run succeeds, or once a job with an open alert had no run in 30 days. Nothing to apply
    /// when no run finished in the window, which leaves an open alert as it is.
    /// </returns>
    public static JobFailedVerdict? Judge(JobOutcome outcome, int failuresInARow, bool open)
    {
        ArgumentNullException.ThrowIfNull(outcome);

        var latest = outcome.Latest;

        if (latest.Count == 0)
        {
            return open && !outcome.Ran ? new JobFailedVerdict(null, null) : null;
        }

        if (latest[0] != JobRunStatus.Failed)
        {
            return new JobFailedVerdict(null, 0);
        }

        var needed = Math.Max(1, failuresInARow);
        var inARow = latest.TakeWhile(status => status == JobRunStatus.Failed).Count();

        return new JobFailedVerdict(open || inARow >= needed ? AlertSeverity.Caution : null, 1);
    }
}
