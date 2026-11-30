namespace Veyra.Core.Telemetry;

/// <summary>
/// The log records that carry an exception, in the order they were stored (VEY-98, ADR 0036), for the issues the
/// Alerting module keeps. Storage implements it.
/// </summary>
public interface IExceptionRecords
{
    /// <summary>Reads the records with an <c>exception.type</c> stored after a bookmark, oldest first.</summary>
    /// <param name="afterId">The storage ID of the last record already read; 0 for none.</param>
    /// <param name="limit">The most records to read.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The records with their storage IDs, by ID.</returns>
    Task<IReadOnlyList<StoredLogRecord>> ReadExceptionsAfterAsync(
        long afterId,
        int limit,
        CancellationToken cancellationToken);
}
