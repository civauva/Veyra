namespace Veyra.Storage.Logs;

/// <summary>What one run of the choice changes, and what waits.</summary>
/// <param name="Added">The properties to index, best first.</param>
/// <param name="Dropped">The automatic properties to stop indexing.</param>
/// <param name="NextInLine">The qualified properties left out for want of room, best first.</param>
internal sealed record LogPropertyChoices(
    IReadOnlyList<LogPropertyAddition> Added,
    IReadOnlyList<LogPropertyDrop> Dropped,
    IReadOnlyList<LogPropertyDemand> NextInLine);
