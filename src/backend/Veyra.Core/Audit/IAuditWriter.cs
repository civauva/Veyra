namespace Veyra.Core.Audit;

/// <summary>
/// Appends audit records to the chain (ADR 0041). The Storage module implements it; Ingestion and Query write through
/// it without referencing Storage.
/// </summary>
public interface IAuditWriter
{
    /// <summary>Chains and stores a batch of records in one transaction, in their order.</summary>
    /// <param name="records">The records. The batch may be empty.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>A task that completes when every record is stored.</returns>
    Task WriteAsync(IReadOnlyList<AuditRecord> records, CancellationToken cancellationToken);
}
