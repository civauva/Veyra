namespace Veyra.Core.LogQueries;

/// <summary>Parts that must all match: joined by <c>AND</c> or by a space.</summary>
/// <param name="Operands">The parts, two or more, in the order written.</param>
/// <param name="Start">Where the first part starts.</param>
/// <param name="End">Where the last part ends.</param>
public sealed record LogQueryAnd(IReadOnlyList<LogQueryNode> Operands, int Start, int End) : LogQueryNode(Start, End);
