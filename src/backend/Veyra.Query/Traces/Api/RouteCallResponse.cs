namespace Veyra.Query.Traces.Api;

/// <summary>A database statement or an outgoing host a route's requests called (VEY-99).</summary>
/// <param name="Target">The statement or the host.</param>
/// <param name="Requests">How many of the route's requests read made the call.</param>
/// <param name="Calls">How many times it was called, in all.</param>
/// <param name="CallsPerRequest">Calls per request of the route, over all of its requests read.</param>
/// <param name="MostPerRequest">The most times one request called it.</param>
/// <param name="TotalMs">How long the calls took together, in milliseconds.</param>
/// <param name="P95Ms">The 95th percentile of one call, in milliseconds.</param>
/// <param name="NPlusOne">Whether one request called it ten or more times: an N+1.</param>
public sealed record RouteCallResponse(
    string Target,
    int Requests,
    int Calls,
    double CallsPerRequest,
    int MostPerRequest,
    double TotalMs,
    double P95Ms,
    bool NPlusOne);
