namespace Veyra.Core.Things;

/// <summary>
/// Reads a thing's ID, <c>kind:environment:name</c> (ADR 0058), the same way for the pins of the Access module and the
/// states of the Query module. It is the topology's block ID (<see cref="Security.VisibleBlocks"/>) for services,
/// hosts, database servers, and containers, and the same shape for jobs and checks.
/// </summary>
public static class ThingIds
{
    /// <summary>The longest ID kept or read, in characters.</summary>
    public const int MaxLength = 400;

    /// <summary>Reads an ID.</summary>
    /// <param name="id">The ID; may be null.</param>
    /// <param name="thing">The thing, when the ID is well formed.</param>
    /// <returns>
    /// Whether it is: at most <see cref="MaxLength"/> characters, a known kind, and a name that is not empty. The name
    /// takes the rest after the second colon, so it may hold colons; nothing may hold a control character.
    /// </returns>
    public static bool TryParse(string? id, out ThingId thing)
    {
        thing = null!;

        if (string.IsNullOrEmpty(id) || id.Length > MaxLength || id.Any(char.IsControl))
        {
            return false;
        }

        var parts = id.Split(':', 3);

        if (parts.Length != 3 || !ThingKinds.IsKind(parts[0]) || parts[2].Length == 0)
        {
            return false;
        }

        thing = new ThingId(parts[0], parts[1], parts[2]);

        return true;
    }
}
