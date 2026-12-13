using Veyra.Core.Alerts;

namespace Veyra.Query.Overview.Headline;

/// <summary>
/// Groups the open alerts into the problems the Overview's headline shows (ADR 0081): one per open incident, one per
/// alert in none. Advice is never a problem (ADR 0061). Pure; tested without a database.
/// </summary>
internal static class HeadlineProblems
{
    /// <summary>
    /// The problems, worst first: by level, then those nobody is on before those someone took, then the oldest first.
    /// </summary>
    /// <param name="alerts">The alerts the person sees; resolved ones and advice are left out.</param>
    /// <param name="members">Which open incident each alert is in.</param>
    /// <param name="incidents">The open incidents by id, for who is on them; one missing reads as nobody on it.</param>
    /// <returns>The problems.</returns>
    public static IReadOnlyList<HeadlineProblem> Group(
        IReadOnlyList<AlertState> alerts,
        IReadOnlyDictionary<Guid, Guid> members,
        IReadOnlyDictionary<Guid, IncidentState> incidents)
    {
        ArgumentNullException.ThrowIfNull(alerts);
        ArgumentNullException.ThrowIfNull(members);
        ArgumentNullException.ThrowIfNull(incidents);

        var open = alerts.Where(alert => alert.ResolvedAt is null && alert.Severity >= AlertSeverity.Warning);

        return
        [
            .. open
                .GroupBy(alert => members.TryGetValue(alert.Id, out var incident) ? incident : alert.Id)
                .Select(group => Problem(group, members, incidents))
                .OrderByDescending(problem => problem.Level)
                .ThenBy(problem => problem.AcknowledgedBy is null ? 0 : 1)
                .ThenBy(problem => problem.Lead.OpenedAt)
                .ThenBy(problem => problem.Lead.Subject.Name, StringComparer.Ordinal),
        ];
    }

    private static HeadlineProblem Problem(
        IEnumerable<AlertState> group,
        IReadOnlyDictionary<Guid, Guid> members,
        IReadOnlyDictionary<Guid, IncidentState> incidents)
    {
        var ordered = group
            .OrderByDescending(alert => alert.Severity)
            .ThenBy(alert => alert.OpenedAt)
            .ThenBy(alert => alert.Subject.Name, StringComparer.Ordinal)
            .ToList();
        var lead = ordered[0];
        Guid? incident = members.TryGetValue(lead.Id, out var id) ? id : null;
        var state = incident is { } key ? incidents.GetValueOrDefault(key) : null;
        var others = ordered
            .Skip(1)
            .OrderBy(alert => alert.OpenedAt)
            .Select(alert => alert.Subject.Name)
            .Where(name => name != lead.Subject.Name)
            .Distinct(StringComparer.Ordinal)
            .ToList();

        return new HeadlineProblem(incident, lead, ordered, others, state?.AcknowledgedBy, state?.AcknowledgedAt);
    }
}
