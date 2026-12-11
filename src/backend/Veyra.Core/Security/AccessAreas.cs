namespace Veyra.Core.Security;

/// <summary>The areas' names in the API, the database, and the policies (ADR 0047).</summary>
public static class AccessAreas
{
    /// <summary>Every area, in the menu's order.</summary>
    public static IReadOnlyList<AccessArea> All { get; } = Enum.GetValues<AccessArea>();

    /// <summary>The name of an area, such as <c>data-flow</c>.</summary>
    /// <param name="area">The area.</param>
    /// <returns>Its name.</returns>
    public static string Name(AccessArea area) => area switch
    {
        AccessArea.TopologyMaps => "topology-maps",
        AccessArea.DataFlow => "data-flow",
        AccessArea.AuditTrail => "audit-trail",
        _ => area.ToString().ToLowerInvariant(),
    };

    /// <summary>Reads an area's name.</summary>
    /// <param name="name">The name, such as <c>logs</c>.</param>
    /// <param name="area">The area, when the name is one.</param>
    /// <returns>Whether it is.</returns>
    public static bool TryParse(string? name, out AccessArea area)
    {
        foreach (var candidate in All)
        {
            if (string.Equals(Name(candidate), name, StringComparison.Ordinal))
            {
                area = candidate;

                return true;
            }
        }

        area = default;

        return false;
    }

    /// <summary>The name of a level: <c>none</c>, <c>view</c>, or <c>edit</c>.</summary>
    /// <param name="level">The level.</param>
    /// <returns>Its name.</returns>
    public static string Name(AreaLevel level) => level.ToString().ToLowerInvariant();

    /// <summary>Reads a level's name.</summary>
    /// <param name="name">The name.</param>
    /// <param name="level">The level, when the name is one.</param>
    /// <returns>Whether it is.</returns>
    public static bool TryParseLevel(string? name, out AreaLevel level)
    {
        foreach (var candidate in Enum.GetValues<AreaLevel>())
        {
            if (string.Equals(Name(candidate), name, StringComparison.Ordinal))
            {
                level = candidate;

                return true;
            }
        }

        level = default;

        return false;
    }

    /// <summary>The policy that requires a level in an area, such as <c>veyra.area.logs.view</c>.</summary>
    /// <param name="area">The area.</param>
    /// <param name="level">View or Edit.</param>
    /// <returns>The policy's name.</returns>
    public static string Policy(AccessArea area, AreaLevel level) => $"veyra.area.{Name(area)}.{Name(level)}";
}
