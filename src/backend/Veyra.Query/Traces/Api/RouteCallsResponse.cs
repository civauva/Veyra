namespace Veyra.Query.Traces.Api;

/// <summary>
/// What a service's requests called, route by route (VEY-99, ADR 0035): from its newest traces in the window, so these
/// are figures of the traces Veyra received, not of every request.
/// </summary>
/// <param name="Requests">How many requests were read.</param>
/// <param name="MaxRequests">
/// The most requests read; when it equals <paramref name="Requests"/>, older ones were left out.
/// </param>
/// <param name="Routes">The routes, those whose calls took longest first.</param>
public sealed record RouteCallsResponse(int Requests, int MaxRequests, IReadOnlyList<RouteCallsRouteResponse> Routes);
