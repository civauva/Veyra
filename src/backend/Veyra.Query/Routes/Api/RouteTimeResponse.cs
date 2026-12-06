namespace Veyra.Query.Routes.Api;

/// <summary>
/// Where a route's time goes (ADR 0058): a request's average time per dependency and in its own code, now and in the
/// equally long period before, from the newest requests of each.
/// </summary>
/// <param name="Requests">How many requests of the window were read.</param>
/// <param name="UsualRequests">How many of the period before were read.</param>
/// <param name="MaxRequests">The most read of each.</param>
/// <param name="AverageMs">A request's average duration now; null without requests.</param>
/// <param name="UsualAverageMs">The same in the period before; null without requests there.</param>
/// <param name="Parts">The parts, the most time per request first.</param>
public sealed record RouteTimeResponse(
    int Requests,
    int UsualRequests,
    int MaxRequests,
    double? AverageMs,
    double? UsualAverageMs,
    IReadOnlyList<TimePartResponse> Parts);
