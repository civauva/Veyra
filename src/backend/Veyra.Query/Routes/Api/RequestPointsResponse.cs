namespace Veyra.Query.Routes.Api;

/// <summary>
/// A route's requests as dots of time against duration (ADR 0058): every failed and every slow one of the newest read,
/// and an even sample of the rest, chosen on the server.
/// </summary>
/// <param name="Points">The dots, oldest first.</param>
/// <param name="Read">How many requests were read, the newest first.</param>
/// <param name="MaxRead">The most read.</param>
/// <param name="P95Ms">The 95th percentile of the requests read, by nearest rank; null without requests.</param>
/// <param name="Failed">How many of them failed.</param>
/// <param name="Slow">How many did not fail and took at least <paramref name="P95Ms"/>.</param>
public sealed record RequestPointsResponse(
    IReadOnlyList<RequestPointResponse> Points,
    int Read,
    int MaxRead,
    double? P95Ms,
    int Failed,
    int Slow);
