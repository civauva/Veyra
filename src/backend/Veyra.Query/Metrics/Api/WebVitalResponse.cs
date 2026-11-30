namespace Veyra.Query.Metrics.Api;

/// <summary>One Core Web Vital at the 75th percentile, as Google rates a site (ADR 0042).</summary>
/// <param name="Name">LCP, INP, CLS, or TTFB.</param>
/// <param name="Unit"><c>ms</c> for the times; <c>1</c> for CLS, a score.</param>
/// <param name="P75">The 75th percentile; null without values.</param>
/// <param name="Rating">How Google rates it; null without values.</param>
/// <param name="Count">How many values were recorded: page loads for LCP and TTFB.</param>
public sealed record WebVitalResponse(string Name, string Unit, double? P75, WebVitalRating? Rating, long Count);
