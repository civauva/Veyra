namespace Veyra.Query.Routes.Api;

/// <summary>A route's requests as its table lists them (ADR 0058): the slowest or the newest, sorted on the server.</summary>
/// <param name="Read">How many requests were read, the newest first.</param>
/// <param name="MaxRead">The most read; when <paramref name="Read"/> equals it, older ones in the window were left out.</param>
/// <param name="Order"><c>slowest</c> or <c>newest</c>.</param>
/// <param name="Requests">The rows.</param>
public sealed record RouteRequestsResponse(
    int Read,
    int MaxRead,
    string Order,
    IReadOnlyList<RouteRequestResponse> Requests);
