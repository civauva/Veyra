namespace Veyra.Core.LogQueries;

/// <summary>Parts of which at least one must match: joined by <c>OR</c>.</summary>
/// <param name="Operands">The parts, two or more, in the order written.</param>
/// <param name="Start">Where the first part starts.</param>
/// <param name="End">Where the last part ends.</param>
public sealed record LogQueryOr(IReadOnlyList<LogQueryNode> Operands, int Start, int End) : LogQueryNode(Start, End);
