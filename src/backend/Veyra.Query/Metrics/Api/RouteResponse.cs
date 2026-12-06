namespace Veyra.Query.Metrics.Api;

/// <summary>One HTTP route of a service over the last five minutes.</summary>
/// <param name="Method">The HTTP method, if the SDK records it.</param>
/// <param name="Route">The route template, for example <c>/payments/{id}</c>; <c>(none)</c> without one.</param>
/// <param name="RequestsPerSecond">Requests per second.</param>
/// <param name="P95Seconds">The 95th percentile of their duration.</param>
/// <param name="ServerErrorRatio">The share answered with a 5xx status.</param>
public sealed record RouteResponse(
    string? Method,
    string Route,
    double RequestsPerSecond,
    double? P95Seconds,
    double? ServerErrorRatio)
{
    /// <summary>
    /// Why the route is behind one of the service's open alerts (VEY-201): <c>errors</c> when its 5xx share is at or
    /// past the error alert's threshold, <c>slow</c> when its p95 is at or past the latency alert's; empty otherwise.
    /// </summary>
    public IReadOnlyList<string> Marks { get; init; } = [];
}
