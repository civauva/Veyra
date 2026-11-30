using Veyra.Ingestion.Otlp;

namespace Veyra.Ingestion.Browser;

/// <summary>
/// What stands between a browser and the pipeline besides the key (ADR 0038): the wrong-key throttle shared with the
/// server endpoint, the limits, and the counts of what was taken and refused.
/// </summary>
/// <param name="Throttle">Blocks an address after repeated wrong keys.</param>
/// <param name="Limiter">The per-visitor and per-app limits.</param>
/// <param name="Traffic">The counts shown on Settings → Browser apps.</param>
/// <param name="Metrics">Adds up the visitors' delta histograms into one series per page (ADR 0042).</param>
internal sealed record BrowserGate(
    FailedKeyThrottle Throttle,
    BrowserLimiter Limiter,
    BrowserTraffic Traffic,
    BrowserMetricAccumulator Metrics);
