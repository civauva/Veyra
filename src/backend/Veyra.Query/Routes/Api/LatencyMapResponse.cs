namespace Veyra.Query.Routes.Api;

/// <summary>
/// A service's or one route's request durations as a heat map (ADR 0058): time steps against duration buckets, each
/// cell the requests that took that long in that step, read from the stored histogram buckets (ADR 0010).
/// </summary>
/// <param name="Range">The range asked for, or <c>custom</c> for a from–to window.</param>
/// <param name="BucketSeconds">The width of a time step.</param>
/// <param name="BoundsMs">
/// The upper bounds of the duration buckets in milliseconds, ascending. A column has one count more than there are
/// bounds: the last counts the requests above the highest bound.
/// </param>
/// <param name="Columns">One column per time step of the window, oldest first, empty steps included.</param>
/// <param name="Requests">Every request counted in the window.</param>
/// <param name="MaxCount">The largest count of any cell, for the colour scale.</param>
public sealed record LatencyMapResponse(
    string Range,
    int BucketSeconds,
    IReadOnlyList<double> BoundsMs,
    IReadOnlyList<LatencyColumnResponse> Columns,
    long Requests,
    long MaxCount)
{
    /// <summary>The start of the window asked for (ADR 0022).</summary>
    public DateTimeOffset From { get; init; }

    /// <summary>The end of the window.</summary>
    public DateTimeOffset To { get; init; }
}
