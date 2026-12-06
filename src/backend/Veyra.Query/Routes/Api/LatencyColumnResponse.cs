namespace Veyra.Query.Routes.Api;

/// <summary>One time step of a latency heat map.</summary>
/// <param name="At">The start of the step.</param>
/// <param name="Counts">
/// The requests per duration bucket, in the order of the map's bounds, the open bucket above the highest last; all
/// zero when nothing arrived.
/// </param>
/// <param name="Requests">The requests of the step.</param>
/// <param name="P95Ms">The 95th percentile of the step in milliseconds, for the dashed line; null without requests.</param>
public sealed record LatencyColumnResponse(
    DateTimeOffset At,
    IReadOnlyList<long> Counts,
    long Requests,
    double? P95Ms);
