namespace Veyra.Query.Waits.Api;

/// <summary>
/// The statements that waited in a pick of the waits by hour (ADR 0058), ranked on the server, from the live view's
/// reads every 30 seconds.
/// </summary>
/// <param name="From">The start of the pick.</param>
/// <param name="To">The end of the pick.</param>
/// <param name="Types">The wait types picked; empty for every type.</param>
/// <param name="Read">How many waiting session reads were read, the newest first.</param>
/// <param name="MaxRead">The most read; when <paramref name="Read"/> equals it, older ones in the pick were left out.</param>
/// <param name="Sort">The order of the rows, such as <c>-waited</c>.</param>
/// <param name="Statements">The rows.</param>
public sealed record WaitedStatementsResponse(
    DateTimeOffset From,
    DateTimeOffset To,
    IReadOnlyList<string> Types,
    int Read,
    int MaxRead,
    string Sort,
    IReadOnlyList<WaitedStatementResponse> Statements);
