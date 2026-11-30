namespace Veyra.Query.Metrics.Api;

/// <summary>How Google rates a Core Web Vital at the 75th percentile (ADR 0042).</summary>
public enum WebVitalRating
{
    /// <summary>At or below the threshold of good, such as LCP 2.5 s.</summary>
    Good,

    /// <summary>Between good and poor.</summary>
    NeedsImprovement,

    /// <summary>Above the threshold of poor, such as LCP 4 s.</summary>
    Poor,
}
