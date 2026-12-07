using Veyra.Core.LogQueries;

namespace Veyra.Storage.Logs;

/// <summary>A property the choice indexes.</summary>
/// <param name="Name">The property.</param>
/// <param name="Kind">How to index it.</param>
/// <param name="Reason">Why, as Settings → Logs shows it.</param>
/// <param name="Replaces">The automatic property it takes the place of, if the budget was full.</param>
internal sealed record LogPropertyAddition(string Name, LogPropertyKind Kind, string Reason, string? Replaces);
