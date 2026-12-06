namespace Veyra.Core.Jobs;

/// <summary>Which jobs <see cref="IJobOutcomes"/> reads, over which window (ADR 0059).</summary>
/// <param name="From">The start of the window, by when runs started, inclusive.</param>
/// <param name="To">The end of the window, exclusive.</param>
/// <param name="Source">The jobs' source: the failed-job rule reads traced jobs only.</param>
/// <param name="Open">
/// The jobs of the open alerts, read whether or not they failed in the window, so an alert can close.
/// </param>
/// <param name="Runs">The most finished runs read per job, newest first.</param>
/// <param name="RanSince">Since when a job counts as still running at all, for <see cref="JobOutcome.Ran"/>.</param>
public sealed record JobOutcomeQuery(
    DateTimeOffset From,
    DateTimeOffset To,
    JobSource Source,
    IReadOnlyList<JobKey> Open,
    int Runs,
    DateTimeOffset RanSince);
