namespace Veyra.Query.Traces.Api;

/// <summary>One route of a service, with what its requests called (VEY-99).</summary>
/// <param name="Route">The route, from <c>http.route</c>; <c>(none)</c> without one.</param>
/// <param name="Method">The HTTP method, or <see langword="null"/>.</param>
/// <param name="Requests">How many of its requests were read.</param>
/// <param name="TotalMs">How long all their calls took together, in milliseconds.</param>
/// <param name="NPlusOne">Whether one of its statements is an N+1.</param>
/// <param name="Statements">The five statements that took longest together.</param>
/// <param name="StatementCount">How many different statements its requests ran.</param>
/// <param name="Hosts">The five outgoing hosts that took longest together.</param>
/// <param name="HostCount">How many different hosts its requests called.</param>
public sealed record RouteCallsRouteResponse(
    string Route,
    string? Method,
    int Requests,
    double TotalMs,
    bool NPlusOne,
    IReadOnlyList<RouteCallResponse> Statements,
    int StatementCount,
    IReadOnlyList<RouteCallResponse> Hosts,
    int HostCount);
