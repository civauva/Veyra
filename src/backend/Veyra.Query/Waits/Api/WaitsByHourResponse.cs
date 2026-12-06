namespace Veyra.Query.Waits.Api;

/// <summary>
/// A database server's waits step by step (ADR 0058), by SQL Server's own wait types or by their categories: the
/// seconds waited in each step, from the running totals the server reports (<c>sqlserver.os.wait.duration</c>).
/// </summary>
/// <param name="Range">The range asked for, or <c>custom</c>.</param>
/// <param name="BucketSeconds">The width of a step: an hour for a week.</param>
/// <param name="Group"><c>type</c> or <c>category</c>: what a row stands for.</param>
/// <param name="Starts">The start of every step, oldest first; each row has one cell per step.</param>
/// <param name="Rows">The rows, the most waited first.</param>
/// <param name="Total">How many rows there are before the limit.</param>
/// <param name="MaxSeconds">The most seconds of any cell, for the colour scale.</param>
public sealed record WaitsByHourResponse(
    string Range,
    int BucketSeconds,
    string Group,
    IReadOnlyList<DateTimeOffset> Starts,
    IReadOnlyList<WaitRowResponse> Rows,
    int Total,
    double MaxSeconds)
{
    /// <summary>The start of the window (ADR 0022).</summary>
    public DateTimeOffset From { get; init; }

    /// <summary>The end of the window.</summary>
    public DateTimeOffset To { get; init; }
}
