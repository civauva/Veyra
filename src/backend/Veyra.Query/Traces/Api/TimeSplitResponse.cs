namespace Veyra.Query.Traces.Api;

/// <summary>
/// Where a trace's time went, by layer (ADR 0086): from the click, or the first span that arrived, to its end. The five
/// layers add up to the total; the browser's before and after are parts of the browser's time.
/// </summary>
/// <param name="TotalMs">The time of the span the trace starts with, in milliseconds.</param>
/// <param name="BrowserMs">The browser's own time: before, between, and after its calls.</param>
/// <param name="BrowserBeforeMs">The browser's time from the click to its first call.</param>
/// <param name="BrowserAfterMs">The browser's time from its last call's answer to the paint.</param>
/// <param name="NetworkMs">
/// A browser call's time the server's span does not cover: DNS, TLS, proxies, load balancers, and queues.
/// </param>
/// <param name="Network">What the browser measured of the network, when it exposes resource timing.</param>
/// <param name="BackendMs">The time services spent on their own work.</param>
/// <param name="DatabaseMs">The time database calls took.</param>
/// <param name="OtherMs">The time other calls took: services, APIs, queues, and calls nothing traced.</param>
/// <param name="StartsAt">
/// What the trace starts with: <c>click</c> (a browser's span), <c>fetch</c> (a browser's call), or <c>server</c>.
/// </param>
/// <param name="Action">The action clicked, when the trace starts with one.</param>
/// <param name="Statements">How many database calls the trace made.</param>
/// <param name="OtherTargets">What the other calls went to, at most three, the longest first.</param>
public sealed record TimeSplitResponse(
    double TotalMs,
    double BrowserMs,
    double BrowserBeforeMs,
    double BrowserAfterMs,
    double NetworkMs,
    NetworkPartsResponse? Network,
    double BackendMs,
    double DatabaseMs,
    double OtherMs,
    string StartsAt,
    string? Action,
    int Statements,
    IReadOnlyList<string> OtherTargets);
