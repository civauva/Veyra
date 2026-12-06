using Veyra.Core.Activity;

namespace Veyra.Storage.Activity;

/// <summary>
/// Stands in for <see cref="WaitedStatementStore"/> when no database is configured, so the modules can start; every use
/// fails with a message that says what to set.
/// </summary>
internal sealed class UnconfiguredWaitedStatements : IWaitedStatements
{
    /// <inheritdoc />
    public Task<WaitedStatements> ListAsync(
        string block,
        DateTimeOffset periodStart,
        DateTimeOffset periodEnd,
        IReadOnlyCollection<string>? waitTypes,
        int maxSamples,
        WaitedOrder order,
        IReadOnlyCollection<string>? queryHashes,
        int limit,
        CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <inheritdoc />
    public Task<IReadOnlyDictionary<string, TimeSpan>> WaitedAsync(
        string block,
        DateTimeOffset periodStart,
        DateTimeOffset periodEnd,
        IReadOnlyCollection<string>? waitTypes,
        int maxSamples,
        CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);
}
