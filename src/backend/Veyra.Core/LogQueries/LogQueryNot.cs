namespace Veyra.Core.LogQueries;

/// <summary>A part that must not match: written <c>NOT part</c> or <c>-part</c>.</summary>
/// <remarks>
/// A record that lacks what the part tests, such as an attribute it does not have, does not match the part, so it
/// matches its <c>NOT</c>. The SQL and the in-memory matcher both keep to this.
/// </remarks>
/// <param name="Operand">The part.</param>
/// <param name="Start">Where <c>NOT</c> or <c>-</c> starts.</param>
/// <param name="End">Where the part ends.</param>
public sealed record LogQueryNot(LogQueryNode Operand, int Start, int End) : LogQueryNode(Start, End);
