namespace Veyra.Query.Explore.Api;

/// <summary>A term of Explore's query that one signal cannot use (ADR 0058).</summary>
/// <param name="Start">Where the term starts in the text, as a UTF-16 offset from 0, as JavaScript counts.</param>
/// <param name="End">Where it ends, exclusive.</param>
/// <param name="Reason">Why the signal cannot use it, a sentence the tab can show as it is.</param>
public sealed record ExploreRefusalResponse(int Start, int End, string Reason);
