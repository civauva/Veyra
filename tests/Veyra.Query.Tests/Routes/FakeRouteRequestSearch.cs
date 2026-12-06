using Veyra.Core.Traces;

namespace Veyra.Query.Tests.Routes;

/// <summary>Answers a route's requests and calls a test adds, filtered and limited as the real store does.</summary>
internal sealed class FakeRouteRequestSearch : IRouteRequestSearch
{
    public List<(RouteRequest Request, string Route)> Requests { get; } = [];

    public List<RequestCall> Calls { get; } = [];

    public Dictionary<string, int> Spans { get; } = new(StringComparer.Ordinal);

    public List<RouteRequestQuery> Queries { get; } = [];

    public Task<IReadOnlyList<RouteRequest>> ListRequestsAsync(
        RouteRequestQuery query,
        int maxRead,
        CancellationToken cancellationToken)
    {
        Queries.Add(query);

        return Task.FromResult<IReadOnlyList<RouteRequest>>(Requests
            .Where(pair => pair.Request.Start >= query.From && pair.Request.Start < query.To)
            .Where(pair => query.Route is null || pair.Route == query.Route)
            .Where(pair => !query.FailedOnly || pair.Request.Failed)
            .Where(pair => query.MinDuration is null || pair.Request.Duration >= query.MinDuration)
            .Where(pair => query.MaxDuration is null || pair.Request.Duration <= query.MaxDuration)
            .Select(pair => pair.Request)
            .OrderByDescending(request => request.Start)
            .Take(maxRead)
            .ToList());
    }

    public Task<IReadOnlyList<RequestCall>> ListCallsAsync(
        string service,
        IReadOnlyList<RouteRequest> requests,
        CancellationToken cancellationToken) =>
        Task.FromResult<IReadOnlyList<RequestCall>>(
            [.. Calls.Where(call => requests.Any(request => request.SpanId == call.SpanId))]);

    public Task<IReadOnlyDictionary<string, int>> CountSpansAsync(
        IReadOnlyCollection<string> traceIds,
        DateTimeOffset periodStart,
        DateTimeOffset periodEnd,
        CancellationToken cancellationToken) =>
        Task.FromResult<IReadOnlyDictionary<string, int>>(
            Spans.Where(pair => traceIds.Contains(pair.Key)).ToDictionary(StringComparer.Ordinal));
}
