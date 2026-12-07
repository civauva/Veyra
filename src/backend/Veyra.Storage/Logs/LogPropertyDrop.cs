namespace Veyra.Storage.Logs;

/// <summary>An automatic property the choice stops indexing.</summary>
/// <param name="Name">The property.</param>
/// <param name="Reason">Why, as Veyra's log says it.</param>
internal sealed record LogPropertyDrop(string Name, string Reason);
