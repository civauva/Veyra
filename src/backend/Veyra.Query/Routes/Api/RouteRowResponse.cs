using Veyra.Query.Metrics.Api;

namespace Veyra.Query.Routes.Api;

/// <summary>One route of a service in the Routes table (ADR 0058), over the window or the pick inside it.</summary>
/// <param name="Method">The HTTP method, when the SDK records it.</param>
/// <param name="Route">The route template, such as <c>/orders/{id}</c>; <c>(none)</c> without one.</param>
/// <param name="Requests">The requests counted.</param>
/// <param name="RequestsPerMinute">The requests per minute.</param>
/// <param name="ErrorRatio">The share answered with a 5xx status; null without requests.</param>
/// <param name="P50Ms">The median duration in milliseconds.</param>
/// <param name="P95Ms">The 95th percentile in milliseconds.</param>
/// <param name="P99Ms">The 99th percentile in milliseconds.</param>
/// <param name="TotalSeconds">The time its requests took together.</param>
/// <param name="ShareOfTime">Its share of the time every route of the service took, from 0 to 1.</param>
/// <param name="UsualRequestsPerMinute">The requests per minute in the equally long period before the window.</param>
/// <param name="UsualP95Ms">The 95th percentile in that period; null when it had no requests.</param>
/// <param name="P95">The 95th percentile per step over the whole window, in milliseconds, for the sparkline.</param>
public sealed record RouteRowResponse(
    string? Method,
    string Route,
    long Requests,
    double RequestsPerMinute,
    double? ErrorRatio,
    double? P50Ms,
    double? P95Ms,
    double? P99Ms,
    double TotalSeconds,
    double? ShareOfTime,
    double? UsualRequestsPerMinute,
    double? UsualP95Ms,
    ChartLineResponse P95);
