using Veyra.Query.Metrics.Api;

namespace Veyra.Query.Routes.Api;

/// <summary>
/// One route's own figures and lines (ADR 0058), for the top of its page: the same figures as its row in the Routes
/// table, against the period before, with its latency and requests per step.
/// </summary>
/// <param name="Row">The route as the table has it, over the whole window.</param>
/// <param name="UsualErrorRatio">The share answered with a 5xx status in the period before; null without requests.</param>
/// <param name="Latency">The 50th, 95th, and 99th percentiles per step, in milliseconds.</param>
/// <param name="Requests">Requests per minute per step: <c>ok</c>, <c>4xx</c>, and <c>5xx</c>.</param>
/// <param name="Range">The range asked for, or <c>custom</c>.</param>
/// <param name="BucketSeconds">The width of a step.</param>
public sealed record RouteFiguresResponse(
    RouteRowResponse Row,
    double? UsualErrorRatio,
    IReadOnlyList<ChartLineResponse> Latency,
    IReadOnlyList<ChartLineResponse> Requests,
    string Range,
    int BucketSeconds)
{
    /// <summary>The start of the window (ADR 0022).</summary>
    public DateTimeOffset From { get; init; }

    /// <summary>The end of the window.</summary>
    public DateTimeOffset To { get; init; }
}
