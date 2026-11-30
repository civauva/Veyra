namespace Veyra.Core.Audit;

/// <summary>Reads and checks the audit trail (ADR 0041). The Storage module implements it.</summary>
public interface IAuditTrail
{
    /// <summary>Lists the records of a query, newest first.</summary>
    /// <param name="query">The window, the filters, and the page.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The records.</returns>
    Task<IReadOnlyList<ChainedAuditRecord>> ListAsync(AuditQuery query, CancellationToken cancellationToken);

    /// <summary>Reads one record by its sequence number.</summary>
    /// <param name="sequence">The number.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The record, or <see langword="null"/> when there is none.</returns>
    Task<ChainedAuditRecord?> GetAsync(long sequence, CancellationToken cancellationToken);

    /// <summary>Recomputes the whole chain from its start, and keeps the result.</summary>
    /// <param name="cancellationToken">Cancels the check.</param>
    /// <returns>The result.</returns>
    Task<AuditCheck> CheckAsync(CancellationToken cancellationToken);

    /// <summary>The latest check's result.</summary>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The result, or <see langword="null"/> before the first check.</returns>
    Task<AuditCheck?> LatestCheckAsync(CancellationToken cancellationToken);
}
