namespace Veyra.Query.Queries.Api;

/// <summary>One fix on a server's tuning list (ADR 0044), with the statements it helps.</summary>
/// <param name="Advice">The advice; for an index merged from several statements, its kind is <c>index</c>.</param>
/// <param name="Statements">The statements it helps, the busiest first.</param>
/// <param name="Seconds">Their time over the range: what the fix can save at most.</param>
/// <param name="Share">That time's share of the server's statement time, from 0 to 1.</param>
public sealed record TuningItemResponse(
    AdviceResponse Advice,
    IReadOnlyList<TuningStatementResponse> Statements,
    double Seconds,
    double Share);
