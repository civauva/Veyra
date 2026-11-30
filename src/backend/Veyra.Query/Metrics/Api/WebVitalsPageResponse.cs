namespace Veyra.Query.Metrics.Api;

/// <summary>The Core Web Vitals of one page of a browser app (ADR 0042).</summary>
/// <param name="Page">The page's route template, such as <c>/vehicles/{id}</c>, else its path.</param>
/// <param name="Loads">The most values any of its vitals recorded: about its page loads.</param>
/// <param name="Vitals">Its vitals, in the order LCP, INP, CLS, TTFB; only those it sent.</param>
public sealed record WebVitalsPageResponse(string Page, long Loads, IReadOnlyList<WebVitalResponse> Vitals);
