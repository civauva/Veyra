namespace Veyra.Core.LogQueries;

/// <summary>Where a grouping was counted (ADR 0060 section 8).</summary>
public enum LogGroupSource
{
    /// <summary>From the counts kept as lines are written, over any range.</summary>
    Counts,

    /// <summary>From the lines themselves, up to a day and within the budget of checked lines.</summary>
    Records,
}
