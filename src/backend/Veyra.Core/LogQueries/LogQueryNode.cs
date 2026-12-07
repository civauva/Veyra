namespace Veyra.Core.LogQueries;

/// <summary>
/// A part of a parsed log query (ADR 0060): a term, or <c>AND</c>, <c>OR</c>, or <c>NOT</c> over other parts. Search,
/// Live, and the rules all read the same tree, so a query means the same everywhere.
/// </summary>
/// <param name="Start">Where the part starts in the text, as a UTF-16 offset from 0.</param>
/// <param name="End">Where it ends, exclusive.</param>
public abstract record LogQueryNode(int Start, int End);
