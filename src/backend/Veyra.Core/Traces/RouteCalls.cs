namespace Veyra.Core.Traces;

/// <summary>What a service's requests called, route by route, from its newest traces in a window (VEY-99).</summary>
/// <param name="Requests">How many requests, the service's server spans, were read.</param>
/// <param name="Calls">The calls, the longest together first.</param>
public sealed record RouteCalls(int Requests, IReadOnlyList<RouteCall> Calls);
