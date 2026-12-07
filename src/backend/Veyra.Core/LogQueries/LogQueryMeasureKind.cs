namespace Veyra.Core.LogQueries;

/// <summary>What a query's stage measures of a numeric property (ADR 0060 section 1).</summary>
public enum LogQueryMeasureKind
{
    /// <summary>How many lines carry the property.</summary>
    Count,

    /// <summary>The average of its values.</summary>
    Avg,

    /// <summary>The least of its values.</summary>
    Min,

    /// <summary>The greatest of its values.</summary>
    Max,

    /// <summary>The median.</summary>
    P50,

    /// <summary>The 90th percentile.</summary>
    P90,

    /// <summary>The 95th percentile.</summary>
    P95,

    /// <summary>The 99th percentile.</summary>
    P99,
}
