namespace Veyra.Core.LogQueries;

/// <summary>
/// How many records a log query's checked terms step over (ADR 0060, section 3), measured before any SQL is run.
/// </summary>
/// <param name="CheckedRecords">The records the checked terms are tested on; 0 when every term is indexed.</param>
/// <param name="Exact">
/// <see langword="true"/> when read from the counts; <see langword="false"/> when it is PostgreSQL's estimate.
/// </param>
/// <param name="CheckedPerHour">
/// The candidate records of each hour of the window, newest hour first, when read from the counts; empty for an
/// estimate. A hint uses them to say how far to narrow the range.
/// </param>
public sealed record LogQueryCost(long CheckedRecords, bool Exact, IReadOnlyList<long> CheckedPerHour)
{
    /// <summary>The cost of a query whose terms are all indexed: nothing is checked.</summary>
    public static LogQueryCost None { get; } = new(0, Exact: true, []);
}
