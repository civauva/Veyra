namespace Veyra.Query.Queries.Api;

/// <summary>A SQL Server's tuning list over the range (ADR 0044): what to do first.</summary>
/// <param name="Range">The range read.</param>
/// <param name="Items">The fixes, the worst and most helpful first: five in Simple, at most 20 in Advanced.</param>
/// <param name="StatementsRead">How many of the server's busiest statements were advised on, at most 30.</param>
/// <param name="ServerSeconds">The server's statement time over the range, without its own and the agent's.</param>
public sealed record TuningResponse(
    string Range,
    IReadOnlyList<TuningItemResponse> Items,
    int StatementsRead,
    double ServerSeconds)
{
    /// <summary>The start of the period the answer covers (ADR 0022).</summary>
    public DateTimeOffset From { get; init; }

    /// <summary>The end of the period the answer covers: now, or the <c>to</c> asked for (ADR 0022).</summary>
    public DateTimeOffset To { get; init; }
}
