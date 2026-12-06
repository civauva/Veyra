namespace Veyra.Query.Routes.Api;

/// <summary>Every route of a service, sorted on the server by the column asked for (ADR 0058).</summary>
/// <param name="Range">The range asked for, or <c>custom</c>.</param>
/// <param name="BucketSeconds">The width of a step of the sparklines.</param>
/// <param name="Sort">The order the rows are in, such as <c>-p95</c>.</param>
/// <param name="Total">How many routes there are; the rows hold at most 500, or 5 in the Simple view.</param>
/// <param name="Routes">The rows.</param>
public sealed record RouteTableResponse(
    string Range,
    int BucketSeconds,
    string Sort,
    int Total,
    IReadOnlyList<RouteRowResponse> Routes)
{
    /// <summary>The start of the window (ADR 0022).</summary>
    public DateTimeOffset From { get; init; }

    /// <summary>The end of the window.</summary>
    public DateTimeOffset To { get; init; }

    /// <summary>The start of the pick the figures cover, at a step's start; the window's start without one.</summary>
    public DateTimeOffset PickFrom { get; init; }

    /// <summary>The end of the pick the figures cover; the window's end without one.</summary>
    public DateTimeOffset PickTo { get; init; }
}
