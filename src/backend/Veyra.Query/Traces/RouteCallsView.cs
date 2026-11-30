using Veyra.Core.Traces;
using Veyra.Query.Traces.Api;

namespace Veyra.Query.Traces;

/// <summary>
/// Puts a service's calls together route by route for its screen (VEY-99): the routes whose calls took longest first,
/// and per route the five statements and five hosts that took longest, with an N+1 marked.
/// </summary>
internal static class RouteCallsView
{
    /// <summary>How many requests a service's calls are read from, newest first.</summary>
    public const int MaxRequests = 2_000;

    /// <summary>The statements and hosts shown per route.</summary>
    private const int _shown = 5;

    /// <summary>Builds the answer.</summary>
    /// <param name="calls">The calls the store read.</param>
    /// <returns>The routes with their calls.</returns>
    public static RouteCallsResponse Build(RouteCalls calls)
    {
        ArgumentNullException.ThrowIfNull(calls);

        var routes = calls.Calls
            .GroupBy(call => (call.Route, call.Method))
            .Select(route =>
            {
                var statements = Longest(route, RouteCallKind.Database);
                var hosts = Longest(route, RouteCallKind.Http);

                return new RouteCallsRouteResponse(
                    route.Key.Route,
                    route.Key.Method,
                    route.First().RouteRequests,
                    route.Sum(call => call.Total.TotalMilliseconds),
                    statements.Any(call => call.NPlusOne),
                    statements.Take(_shown).ToList(),
                    statements.Count,
                    hosts.Take(_shown).ToList(),
                    hosts.Count);
            })
            .OrderByDescending(route => route.TotalMs)
            .ThenBy(route => route.Route, StringComparer.Ordinal)
            .ToList();

        return new RouteCallsResponse(calls.Requests, MaxRequests, routes);
    }

    private static List<RouteCallResponse> Longest(IEnumerable<RouteCall> calls, RouteCallKind kind) =>
        calls
            .Where(call => call.Kind == kind)
            .OrderByDescending(call => call.Total)
            .ThenBy(call => call.Target, StringComparer.Ordinal)
            .Select(call => new RouteCallResponse(
                call.Target,
                call.Requests,
                call.Calls,
                call.RouteRequests == 0 ? 0 : (double)call.Calls / call.RouteRequests,
                call.MostPerRequest,
                call.Total.TotalMilliseconds,
                call.P95.TotalMilliseconds,
                kind == RouteCallKind.Database && call.MostPerRequest >= TraceView.RepeatThreshold))
            .ToList();
}
