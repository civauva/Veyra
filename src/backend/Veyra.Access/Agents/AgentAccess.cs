using Veyra.Access.Teams;
using Veyra.Core.Security;

namespace Veyra.Access.Agents;

/// <summary>
/// What an AI agent may read with its key (ADR 0084): its team's areas, environments, and blocks as a Viewer, never
/// the areas that hold Veyra's own configuration, people, or audit trail, and only the sensitive kinds its key allows.
/// </summary>
internal static class AgentAccess
{
    /// <summary>The areas no agent reads, whatever its team allows.</summary>
    public static readonly IReadOnlySet<AccessArea> Never = new HashSet<AccessArea>
    {
        AccessArea.Integrations,
        AccessArea.Settings,
        AccessArea.Users,
        AccessArea.AuditTrail,
        AccessArea.DataFlow,
    };

    /// <summary>The access of an agent key.</summary>
    /// <param name="team">The key's team.</param>
    /// <param name="key">The key.</param>
    /// <returns>Its access, never an Admin's.</returns>
    public static CallerAccess For(Team team, AgentKey key)
    {
        ArgumentNullException.ThrowIfNull(team);
        ArgumentNullException.ThrowIfNull(key);

        var viewer = AccessGrants.Combine(VeyraRole.Viewer, false, [team]);
        var levels = viewer.Levels
            .Where(pair => !Never.Contains(pair.Key))
            .ToDictionary(pair => pair.Key, pair => pair.Value);

        return viewer with
        {
            IsAdmin = false,
            Levels = levels,
            SimpleOnly = false,
            ShowSqlText = key.ShowSqlText,
            ShowLogBodies = key.ShowLogBodies,
            ShowRequestDetails = key.ShowRequestDetails,
        };
    }
}
