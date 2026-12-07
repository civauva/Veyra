using Veyra.Core.LogRules;

namespace Veyra.Core.Telemetry;

/// <summary>
/// Persists log records. The Storage module implements it; the Ingestion module writes through it without
/// referencing Storage.
/// </summary>
public interface ILogWriter
{
    /// <summary>
    /// Stores a batch of records in one round trip.
    /// </summary>
    /// <param name="records">The records to store. The batch may be empty.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>A task that completes when every record is stored.</returns>
    Task WriteAsync(IReadOnlyList<LogRecord> records, CancellationToken cancellationToken) =>
        WriteAsync(records, [], cancellationToken);

    /// <summary>
    /// Stores a batch of records and the lines each log rule matched in it (ADR 0060 section 5), in one transaction, so
    /// a retried batch counts once.
    /// </summary>
    /// <param name="records">The records to store. The batch may be empty, and then nothing is stored.</param>
    /// <param name="ruleCounts">The lines each rule matched in the batch, per minute.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>A task that completes when every record and count is stored.</returns>
    Task WriteAsync(
        IReadOnlyList<LogRecord> records,
        IReadOnlyList<LogRuleCount> ruleCounts,
        CancellationToken cancellationToken);
}
