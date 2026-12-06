using Veyra.Query.Queries.Api;

namespace Veyra.Query.Queries;

/// <summary>A statement of a server over a window, with its row and the tuning advisor's advice (ADR 0044).</summary>
/// <param name="Statement">The statement, with its runs and plans.</param>
/// <param name="Row">Its row as the Queries tab lists it, with the plan's findings.</param>
/// <param name="Advice">The advisor's advice, the worst first.</param>
internal sealed record AdvisedStatement(
    Statement Statement,
    QueryRowResponse Row,
    IReadOnlyList<AdviceResponse> Advice);
