using Veyra.Core.Topology;

namespace Veyra.Storage.Calls;

/// <summary>
/// Stands in for <see cref="CallCountStore"/> when no database is configured, so the modules can start; every use fails
/// with a message that says what to set.
/// </summary>
internal sealed class UnconfiguredCallCounts : ICallCounts
{
    /// <inheritdoc />
    public Task<IReadOnlyList<CallCount>> ListAsync(
        DateTimeOffset windowStart,
        DateTimeOffset windowEnd,
        IReadOnlyList<string>? environments,
        CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <inheritdoc />
    public Task<IReadOnlyList<ServiceHost>> ListHostsAsync(
        DateTimeOffset since,
        IReadOnlyList<string>? environments,
        CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <inheritdoc />
    public Task<CallFlow> ReadFlowAsync(
        DateTimeOffset windowStart,
        DateTimeOffset windowEnd,
        IReadOnlyList<CallKey> keys,
        TimeSpan stepLength,
        CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <inheritdoc />
    public Task<IReadOnlyList<CallSample>> ListSamplesAsync(
        DateTimeOffset windowStart,
        DateTimeOffset windowEnd,
        IReadOnlyList<CallKey> keys,
        bool failed,
        int limit,
        CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);
}
