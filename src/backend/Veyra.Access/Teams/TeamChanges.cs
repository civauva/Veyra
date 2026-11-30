using Veyra.Core.Security;

namespace Veyra.Access.Teams;

/// <summary>Says in words what changed in a team, for the audit trail (ADR 0047). Pure logic.</summary>
internal static class TeamChanges
{
    /// <summary>Describes the difference between a team before and after a change.</summary>
    /// <param name="before">The team before.</param>
    /// <param name="after">The team after.</param>
    /// <returns>The changes, such as "Logs view to edit; SQL statement text shown", or "nothing".</returns>
    public static string Describe(Team before, Team after)
    {
        ArgumentNullException.ThrowIfNull(before);
        ArgumentNullException.ThrowIfNull(after);

        var changes = new List<string>();

        if (before.Name != after.Name)
        {
            changes.Add($"renamed from {before.Name}");
        }

        foreach (var area in AccessAreas.All)
        {
            var was = before.Areas.GetValueOrDefault(area);
            var now = after.Areas.GetValueOrDefault(area);

            if (was != now)
            {
                changes.Add($"{AccessAreas.Name(area)} {AccessAreas.Name(was)} to {AccessAreas.Name(now)}");
            }
        }

        Switch(changes, "SQL statement text", before.ShowSqlText, after.ShowSqlText);
        Switch(changes, "log message bodies", before.ShowLogBodies, after.ShowLogBodies);
        Switch(changes, "request details", before.ShowRequestDetails, after.ShowRequestDetails);

        if (before.SimpleOnly != after.SimpleOnly)
        {
            changes.Add(after.SimpleOnly ? "kept to the Simple view" : "no longer kept to the Simple view");
        }

        Scope(changes, "environments", before.Environments, after.Environments);
        Scope(changes, "blocks", before.Blocks, after.Blocks);

        if (before.SingleSignOnGroup != after.SingleSignOnGroup)
        {
            changes.Add(after.SingleSignOnGroup is null
                ? "no longer follows a single sign-on group"
                : $"follows the single sign-on group {after.SingleSignOnGroup}");
        }

        return changes.Count == 0 ? "nothing" : string.Join("; ", changes);
    }

    private static void Switch(List<string> changes, string kind, bool before, bool after)
    {
        if (before != after)
        {
            changes.Add(after ? $"{kind} shown" : $"{kind} hidden");
        }
    }

    private static void Scope(List<string> changes, string what, IReadOnlyList<string>? before, IReadOnlyList<string>? after)
    {
        var was = before is null ? "all" : string.Join(", ", before.Order(StringComparer.Ordinal));
        var now = after is null ? "all" : string.Join(", ", after.Order(StringComparer.Ordinal));

        if (was != now)
        {
            changes.Add($"{what} {now}");
        }
    }
}
