namespace Veyra.Core.LogQueries;

/// <summary>A parsed log query: its tree and its terms, or why it did not parse.</summary>
/// <param name="Root">The tree; <see langword="null"/> for an empty query or one that did not parse.</param>
/// <param name="Terms">Every term, in the order written; empty when the query did not parse.</param>
/// <param name="Error">Why it did not parse; <see langword="null"/> when it did.</param>
/// <param name="Stage">What it counts after <c>|</c>, or <see langword="null"/> for a search alone (ADR 0060).</param>
public sealed record LogQueryParse(
    LogQueryNode? Root,
    IReadOnlyList<LogQueryTerm> Terms,
    LogQueryError? Error,
    LogQueryStage? Stage = null)
{
    /// <summary>The parse of an empty query: no terms, no error.</summary>
    public static LogQueryParse Empty { get; } = new(null, [], null);

    /// <summary>
    /// Whether every term is <see cref="LogQueryTerm.IsPlain"/>, so the query is the plain AND of ADR 0024, which every
    /// signal of Explore reads.
    /// </summary>
    public bool IsPlain => Terms.All(term => term.IsPlain);

    /// <summary>A parse that failed.</summary>
    /// <param name="error">Why.</param>
    /// <returns>The parse.</returns>
    public static LogQueryParse Failed(LogQueryError error) => new(null, [], error);
}
