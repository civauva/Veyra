using Veyra.Core.Security;

namespace Veyra.Access.Teams;

/// <summary>
/// Combines a person's role and teams into what they may see and do (ADR 0047). Teams only add: a person gets the
/// most any of their teams allows, capped by their role, and sees what any one team grants. Pure logic, tested without
/// a database.
/// </summary>
internal static class AccessGrants
{
    /// <summary>Combines a person's role, auditor flag, and teams.</summary>
    /// <param name="role">Their role: the most they may ever do, and Admin for everything.</param>
    /// <param name="auditor">Whether they may read the audit trail without being an Admin (ADR 0041).</param>
    /// <param name="teams">Their teams.</param>
    /// <returns>Their access.</returns>
    public static CallerAccess Combine(VeyraRole role, bool auditor, IReadOnlyList<Team> teams)
    {
        ArgumentNullException.ThrowIfNull(teams);

        var names = teams.Select(team => team.Name).ToList();

        if (role == VeyraRole.Admin)
        {
            return CallerAccess.Everything with { Teams = names };
        }

        var cap = role == VeyraRole.Editor ? AreaLevel.Edit : AreaLevel.View;
        var levels = new Dictionary<AccessArea, AreaLevel>();

        foreach (var area in AccessAreas.All)
        {
            var most = teams.Select(team => team.Areas.GetValueOrDefault(area)).DefaultIfEmpty().Max();

            if (area == AccessArea.AuditTrail && auditor)
            {
                most = (AreaLevel)Math.Max((int)most, (int)AreaLevel.View);
            }

            var level = (AreaLevel)Math.Min((int)most, (int)cap);

            if (level > AreaLevel.None)
            {
                levels[area] = level;
            }
        }

        return new CallerAccess(
            false,
            levels,
            teams.Count == 0 || teams.All(team => team.SimpleOnly),
            teams.Any(team => team.ShowSqlText),
            teams.Any(team => team.ShowLogBodies),
            teams.Any(team => team.ShowRequestDetails),
            Union(teams.Select(team => team.Environments)),
            Union(teams.Select(team => team.Blocks)),
            names)
        {
            // Each team's environments and blocks go together: one team's blocks never widen another's environments.
            Grants = [.. teams.Select(team => new ScopeGrant(team.Environments, team.Blocks))],
        };
    }

    // One team that sees everything makes the person see everything; otherwise what the teams list together.
    private static HashSet<string>? Union(IEnumerable<IReadOnlyList<string>?> lists)
    {
        var union = new HashSet<string>(StringComparer.Ordinal);

        foreach (var list in lists)
        {
            if (list is null)
            {
                return null;
            }

            union.UnionWith(list);
        }

        return union;
    }
}
