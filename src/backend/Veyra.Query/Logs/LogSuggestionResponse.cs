namespace Veyra.Query.Logs;

/// <summary>A property's name or value to suggest.</summary>
/// <param name="Text">The name or the value.</param>
/// <param name="Records">
/// For a name, how many records of the last 24 hours of the range carried it; null for a value.
/// </param>
public sealed record LogSuggestionResponse(string Text, long? Records);
