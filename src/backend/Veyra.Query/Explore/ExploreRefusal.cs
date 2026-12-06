namespace Veyra.Query.Explore;

/// <summary>A term of Explore's query that one signal cannot use, where it is, and why (ADR 0058).</summary>
/// <param name="Start">Where the term starts in the text, as a UTF-16 offset from 0, as JavaScript counts.</param>
/// <param name="End">Where it ends, exclusive.</param>
/// <param name="Reason">A sentence the tab can show as it is.</param>
internal sealed record ExploreRefusal(int Start, int End, string Reason);
