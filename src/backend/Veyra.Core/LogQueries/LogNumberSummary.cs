namespace Veyra.Core.LogQueries;

/// <summary>The figures of an indexed number over a window, from its sketch (ADR 0060 section 8).</summary>
/// <param name="Count">How many lines carried a number; exact.</param>
/// <param name="Avg">The average; exact.</param>
/// <param name="Min">The least value; exact.</param>
/// <param name="Max">The greatest value; exact.</param>
/// <param name="P50">The median, within 2.2%.</param>
/// <param name="P90">The 90th percentile, within 2.2%.</param>
/// <param name="P95">The 95th percentile, within 2.2%.</param>
/// <param name="P99">The 99th percentile, within 2.2%.</param>
public sealed record LogNumberSummary(
    long Count,
    double Avg,
    double Min,
    double Max,
    double P50,
    double P90,
    double P95,
    double P99)
{
    /// <summary>No values.</summary>
    public static LogNumberSummary Empty { get; } = new(0, 0, 0, 0, 0, 0, 0, 0);

    /// <summary>The figure a measure asks for.</summary>
    /// <param name="kind">The measure.</param>
    /// <returns>The figure; the count as a number for <see cref="LogQueryMeasureKind.Count"/>.</returns>
    public double Of(LogQueryMeasureKind kind) => kind switch
    {
        LogQueryMeasureKind.Count => Count,
        LogQueryMeasureKind.Avg => Avg,
        LogQueryMeasureKind.Min => Min,
        LogQueryMeasureKind.Max => Max,
        LogQueryMeasureKind.P50 => P50,
        LogQueryMeasureKind.P90 => P90,
        LogQueryMeasureKind.P95 => P95,
        LogQueryMeasureKind.P99 => P99,
        _ => throw new ArgumentOutOfRangeException(nameof(kind), kind, "Unknown measure."),
    };
}
