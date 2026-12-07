namespace Veyra.Alerting.Advice;

/// <summary>One page of the Advice list as the read finds it (ADR 0067).</summary>
/// <param name="Rows">The page's rows, in order.</param>
/// <param name="Things">The rows per thing under every filter but the thing.</param>
/// <param name="Total">The rows under every filter.</param>
/// <param name="Next">Where the next page starts, or <see langword="null"/> after the last.</param>
internal sealed record AdvicePage(
    IReadOnlyList<AdviceRow> Rows,
    IReadOnlyList<AdviceThingCount> Things,
    int Total,
    AdviceCursor? Next);
