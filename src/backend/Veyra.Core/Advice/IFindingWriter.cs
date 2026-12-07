namespace Veyra.Core.Advice;

/// <summary>
/// Stores the findings of the reads that work them out (ADR 0067), with their first and last sighting. The Alerting
/// module implements it; the Query module's advice sweep hands it each SQL Server's findings and tuning advice.
/// </summary>
public interface IFindingWriter
{
    /// <summary>
    /// Replaces one block's findings of one source with a read's: each is found, for the first time or again, and the
    /// block's others of the source are gone. A gone finding that is found again keeps its first sighting and is back.
    /// </summary>
    /// <param name="found">The read's findings.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>A task that completes when the set is stored.</returns>
    Task ReplaceAsync(FindingSet found, CancellationToken cancellationToken);
}
