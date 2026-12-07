namespace Veyra.Core.LogQueries;

/// <summary>What a log query is run for, which decides how many records it steps over (ADR 0060, section 3).</summary>
public enum LogQueryUse
{
    /// <summary>One page of records, newest first: the walk stops when the page is full.</summary>
    Page,

    /// <summary>
    /// Counting every match of the window, for the chart and the groups: every candidate is stepped over.
    /// </summary>
    Count,
}
