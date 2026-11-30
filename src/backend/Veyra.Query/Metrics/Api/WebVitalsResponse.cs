namespace Veyra.Query.Metrics.Api;

/// <summary>A browser app's Core Web Vitals over the window (ADR 0042).</summary>
/// <param name="App">The vitals of the whole app, in the order LCP, INP, CLS, TTFB; only those it sent.</param>
/// <param name="Pages">The pages with the most page loads, most first, at most 50.</param>
public sealed record WebVitalsResponse(IReadOnlyList<WebVitalResponse> App, IReadOnlyList<WebVitalsPageResponse> Pages);
