namespace Veyra.Query.Traces.Api;

/// <summary>An action's time split by layer at one percentile (ADR 0086), in milliseconds.</summary>
/// <param name="TotalMs">From the click to the paint.</param>
/// <param name="BrowserMs">The browser's own time.</param>
/// <param name="NetworkMs">The network and the path between.</param>
/// <param name="BackendMs">The services' own work.</param>
/// <param name="DatabaseMs">Database calls.</param>
/// <param name="OtherMs">Other calls.</param>
public sealed record SplitShareResponse(
    double TotalMs,
    double BrowserMs,
    double NetworkMs,
    double BackendMs,
    double DatabaseMs,
    double OtherMs);
