namespace Veyra.Query.Logs;

/// <summary>What the query bar may suggest (ADR 0060, section 8): property names, or one property's values.</summary>
/// <param name="Items">The names, most records first, or the values, the most recently seen first.</param>
public sealed record LogSuggestionsResponse(IReadOnlyList<LogSuggestionResponse> Items);
