namespace Veyra.Core.LogQueries;

/// <summary>
/// Receives what queries ask of properties (ADR 0063, section 1), from which Veyra chooses what to index. The planner
/// reports every query it measures; storage adds them up in memory and writes them once a minute.
/// </summary>
public interface ILogPropertyUses
{
    /// <summary>
    /// Records a measured query. It returns at once and never fails the query: nothing is written on the request path.
    /// </summary>
    /// <param name="condition">The query's condition.</param>
    /// <param name="checkedRecords">The records its checked terms step over, or would have.</param>
    /// <param name="refused">Whether it was refused.</param>
    void Record(LogQueryNode condition, long checkedRecords, bool refused);
}
