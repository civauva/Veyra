namespace Veyra.Core.Jobs;

/// <summary>
/// Reads how the jobs that may need an alert ended (ADR 0059): the jobs with a failed run in a window and the jobs of
/// open alerts, each with its newest finished runs. It is the failed-job rule's own read, so the rule never adds up
/// every job's runs as the Jobs list does.
/// </summary>
public interface IJobOutcomes
{
    /// <summary>Reads the newest finished runs of the jobs that failed in a window, and of the jobs asked for.</summary>
    /// <param name="query">The window, the source, the jobs of the open alerts, and how many runs each.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>One outcome per job, in no particular order.</returns>
    Task<IReadOnlyList<JobOutcome>> ListAsync(JobOutcomeQuery query, CancellationToken cancellationToken);
}
