using Veyra.Core.Security;

namespace Veyra.Access.Teams;

/// <summary>What a team must hold before it is saved (ADR 0047). Pure logic, tested without a database.</summary>
internal static class TeamRules
{
    /// <summary>The longest name.</summary>
    public const int MaxName = 100;

    /// <summary>The longest description.</summary>
    public const int MaxDescription = 500;

    /// <summary>The most environments a team lists.</summary>
    public const int MaxEnvironments = 50;

    /// <summary>The most blocks and systems a team lists.</summary>
    public const int MaxBlocks = 500;

    /// <summary>The longest single sign-on group.</summary>
    public const int MaxGroup = 200;

    /// <summary>
    /// The areas where only Admins change anything, so a team opens them to View at most: nobody may widen their own
    /// access through people, settings, or integrations. The dependency map's catalog is edited by Admins only (ADR 0046),
    /// and the data flow has nothing to change. Topology maps are not here: teams design their own (ADR 0078).
    /// </summary>
    public static IReadOnlySet<AccessArea> ViewOnlyAreas { get; } = new HashSet<AccessArea>
    {
        AccessArea.Topology,
        AccessArea.DataFlow,
        AccessArea.Integrations,
        AccessArea.Settings,
        AccessArea.Users,
        AccessArea.AuditTrail,
    };

    /// <summary>Says what is wrong with a team, or nothing.</summary>
    /// <param name="team">The team.</param>
    /// <returns>The problem in words, or <see langword="null"/> when it may be saved.</returns>
    public static string? Problem(Team team)
    {
        ArgumentNullException.ThrowIfNull(team);

        if (string.IsNullOrWhiteSpace(team.Name) || team.Name.Trim().Length > MaxName)
        {
            return $"A team needs a name of at most {MaxName} characters.";
        }

        if (team.Areas.FirstOrDefault(area => area.Value > AreaLevel.View && ViewOnlyAreas.Contains(area.Key)) is
            { Key: var adminArea, Value: > AreaLevel.View })
        {
            return $"Only Admins change {AccessAreas.Name(adminArea)}; a team opens it to view at most.";
        }

        if (team.Description is { Length: > MaxDescription })
        {
            return $"A description is at most {MaxDescription} characters.";
        }

        if (team.Environments is { } environments
            && (environments.Count > MaxEnvironments
                || environments.Any(environment => string.IsNullOrWhiteSpace(environment) || environment.Length > 100)))
        {
            return $"A team lists at most {MaxEnvironments} environments, each named.";
        }

        if (team.Blocks is { } blocks && (blocks.Count > MaxBlocks || !blocks.All(IsBlock)))
        {
            return $"A team lists at most {MaxBlocks} blocks, each a system or kind:environment:name.";
        }

        if (team.SingleSignOnGroup is { } group && (string.IsNullOrWhiteSpace(group) || group.Length > MaxGroup))
        {
            return $"A single sign-on group is at most {MaxGroup} characters.";
        }

        return null;
    }

    /// <summary>Whether a block names a system (<c>system:</c> and its ID) or a block (kind, environment, name).</summary>
    /// <param name="block">The block.</param>
    /// <returns>Whether it does.</returns>
    public static bool IsBlock(string? block)
    {
        if (block is null || block.Length > 300)
        {
            return false;
        }

        if (block.StartsWith("system:", StringComparison.Ordinal))
        {
            return block.Length > "system:".Length;
        }

        var parts = block.Split(':', 3);

        return parts.Length == 3
            && parts[0] is "service" or "database" or "external" or "host" or "container" or "agent"
            && parts[2].Trim().Length > 0;
    }
}
