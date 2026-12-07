namespace Veyra.Core.LogQueries;

/// <summary>
/// The event types of log lines (ADR 0060, section 6): the message templates lines were written from, with how many
/// lines each had in a range and its trend, read from the counts kept as lines are written.
/// </summary>
public interface ILogEventTypes
{
    /// <summary>Lists the event types of a range.</summary>
    /// <param name="request">The range, its filters, the width of the trend's buckets, the order, and how many.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>
    /// The types, or <see langword="null"/> when the query filters on more than service, environment, and level,
    /// which the counts do not keep.
    /// </returns>
    Task<LogEventTypeList?> ListAsync(LogEventTypeRequest request, CancellationToken cancellationToken);
}
