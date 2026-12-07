namespace Veyra.Core.LogQueries;

/// <summary>A chosen property, whose values the log writer counts (ADR 0060 section 8).</summary>
/// <param name="Name">The attribute's name.</param>
/// <param name="Kind">Text or a number; a number's values are also sketched.</param>
/// <param name="Since">When it was chosen: lines before were never counted by it.</param>
public sealed record LogChosenProperty(string Name, LogPropertyKind Kind, DateTimeOffset Since);
