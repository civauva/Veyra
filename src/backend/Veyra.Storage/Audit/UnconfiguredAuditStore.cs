using Veyra.Core.Audit;

namespace Veyra.Storage.Audit;

/// <summary>
/// Stands in for <see cref="AuditStore"/> when no database is configured, so the modules can start; every use fails
/// with a message that says what to set.
/// </summary>
internal sealed class UnconfiguredAuditStore : IAuditWriter, IAuditTrail
{
    /// <inheritdoc />
    public Task WriteAsync(IReadOnlyList<AuditRecord> records, CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <inheritdoc />
    public Task<IReadOnlyList<ChainedAuditRecord>> ListAsync(AuditQuery query, CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <inheritdoc />
    public Task<ChainedAuditRecord?> GetAsync(long sequence, CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <inheritdoc />
    public Task<AuditCheck> CheckAsync(CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <inheritdoc />
    public Task<AuditCheck?> LatestCheckAsync(CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);
}
