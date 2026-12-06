namespace Veyra.Core.Traces;

/// <summary>
/// Reads the requests of one service and what each called, for a route's own page (ADR 0058). The Storage module
/// implements it; the Query module reads through it. Every read is bounded by the requests it reads, so its cost does
/// not grow with how busy the window was.
/// </summary>
public interface IRouteRequestSearch
{
    /// <summary>The newest requests that match a query, newest first.</summary>
    /// <param name="query">The window, the service, the route, and the filters.</param>
    /// <param name="maxRead">The most requests read.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The requests, newest first.</returns>
    Task<IReadOnlyList<RouteRequest>> ListRequestsAsync(
        RouteRequestQuery query,
        int maxRead,
        CancellationToken cancellationToken);

    /// <summary>What some requests of a service called while each ran, per request and target.</summary>
    /// <param name="service">The service that received the requests; only its own client spans count.</param>
    /// <param name="requests">The requests, as <see cref="ListRequestsAsync"/> read them.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The calls, per request and target.</returns>
    Task<IReadOnlyList<RequestCall>> ListCallsAsync(
        string service,
        IReadOnlyList<RouteRequest> requests,
        CancellationToken cancellationToken);

    /// <summary>How many spans of each trace have arrived, from the counts kept per trace (ADR 0057).</summary>
    /// <param name="traceIds">The trace IDs, in lower-case hex.</param>
    /// <param name="periodStart">The start of the days to count, at or before the traces' first span.</param>
    /// <param name="periodEnd">The end of the days to count.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The span count per trace ID; a trace without counts is left out.</returns>
    Task<IReadOnlyDictionary<string, int>> CountSpansAsync(
        IReadOnlyCollection<string> traceIds,
        DateTimeOffset periodStart,
        DateTimeOffset periodEnd,
        CancellationToken cancellationToken);
}
