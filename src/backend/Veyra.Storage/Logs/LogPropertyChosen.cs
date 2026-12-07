using Veyra.Core.LogQueries;

namespace Veyra.Storage.Logs;

/// <summary>A property indexed now, as the choice sees it.</summary>
/// <param name="Name">The property.</param>
/// <param name="Kind">How it is indexed.</param>
/// <param name="Pinned">Whether an Admin pinned it, so it is never dropped.</param>
/// <param name="AddedAt">When it was chosen or pinned.</param>
internal sealed record LogPropertyChosen(string Name, LogPropertyKind Kind, bool Pinned, DateTimeOffset AddedAt);
