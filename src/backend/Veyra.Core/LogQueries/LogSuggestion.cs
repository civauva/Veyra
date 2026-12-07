namespace Veyra.Core.LogQueries;

/// <summary>A property's name or value the query bar may suggest (ADR 0060, section 8).</summary>
/// <param name="Text">The name or the value.</param>
/// <param name="Records">
/// For a name, how many records of the range carried it; <see langword="null"/> for a value, whose records are not
/// counted.
/// </param>
public sealed record LogSuggestion(string Text, long? Records);
