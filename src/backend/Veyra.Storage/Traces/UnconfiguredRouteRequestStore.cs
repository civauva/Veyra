using Veyra.Core.Traces;

namespace Veyra.Storage.Traces;

/// <summary>
/// Stands in for <see cref="RouteRequestStore"/> when no database is configured, so the modules can start; every use
/// fails with a message that says what to set.
/// </summary>
internal sealed class UnconfiguredRouteRequestStore : IRouteRequestSearch
{
    /// <inheritdoc />
    public Task<IReadOnlyList<RouteRequest>> ListRequestsAsync(
        RouteRequestQuery query,
        int maxRead,
        CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <inheritdoc />
    public Task<IReadOnlyList<RequestCall>> ListCallsAsync(
        string service,
        IReadOnlyList<RouteRequest> requests,
        CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <inheritdoc />
    public Task<IReadOnlyDictionary<string, int>> CountSpansAsync(
        IReadOnlyCollection<string> traceIds,
        DateTimeOffset periodStart,
        DateTimeOffset periodEnd,
        CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);
}
