using Veyra.Core.Telemetry;

namespace Veyra.Core.LogQueries;

/// <summary>
/// Measures a log query before it runs, so a query that would step over too many records is refused with a hint
/// instead of running slowly (ADR 0060, section 3). The storage module implements it.
/// </summary>
public interface ILogQueryCosts
{
    /// <summary>Bounds the records a query's checked terms will step over.</summary>
    /// <param name="query">The query, with its condition.</param>
    /// <param name="use">Whether it lists one page or counts every match.</param>
    /// <param name="cancellationToken">Cancels the measuring.</param>
    /// <returns>
    /// The cost: exact from the counts where they hold the indexed part, otherwise PostgreSQL's estimate.
    /// </returns>
    Task<LogQueryCost> MeasureAsync(LogQuery query, LogQueryUse use, CancellationToken cancellationToken);
}
