namespace Veyra.Core.Jobs;

/// <summary>How one job's newest finished runs ended (ADR 0059).</summary>
/// <param name="Job">The job: its source, environment, block, and name, so replicas of one service are one job.</param>
/// <param name="Latest">
/// The statuses of its newest finished runs in the window, newest first by when they ended, not when they started, so a
/// long run that ends after a shorter later one counts as the newer. Empty when none finished in the window.
/// </param>
/// <param name="Ran">Whether the job had any run since <see cref="JobOutcomeQuery.RanSince"/>.</param>
public sealed record JobOutcome(JobKey Job, IReadOnlyList<JobRunStatus> Latest, bool Ran);
