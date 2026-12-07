using Veyra.Core.Alerts;
using Veyra.Core.Security;
using Veyra.Core.Things;
using Veyra.Query.Home;
using Veyra.Query.Resources;
using Veyra.Query.Things.Api;

namespace Veyra.Query.Things;

/// <summary>
/// Inventory's list of every thing (ADR 0058): the things of every kind together, worst first, each with what needs
/// you, and each kind counted under the other filters for its chip. Pure; tested without a database.
/// </summary>
/// <remarks>
/// A thing's health is that of its open alerts (ADR 0007), matched as its page and its pin match them
/// (<see cref="ThingAlerts"/>), so a row, its page, and its pin always agree. The order is the resource lists' own:
/// critical alerts, warnings, silent things, then the rest, by name within each.
/// </remarks>
internal static class ThingList
{
    /// <summary>Ranks the things and takes the page a cursor points at.</summary>
    /// <param name="candidates">The things of every kind the person sees, of the environment and the search.</param>
    /// <param name="alerts">The alerts; resolved ones and those the person does not see are left out.</param>
    /// <param name="scope">What the person sees.</param>
    /// <param name="filter">The kind and health chips.</param>
    /// <param name="readable">The kinds whose areas the person may view; the others are neither listed nor counted.</param>
    /// <param name="cursor">The cursor of the previous page; null for the first.</param>
    /// <param name="limit">The most things on the page.</param>
    /// <returns>The page, or null when the cursor is not one Veyra issued.</returns>
    public static ThingListResponse? Page(
        IReadOnlyList<ThingCandidate> candidates,
        IReadOnlyList<AlertState> alerts,
        ReadScope scope,
        ThingListFilter filter,
        IReadOnlySet<string> readable,
        string? cursor,
        int limit)
    {
        ArgumentNullException.ThrowIfNull(candidates);
        ArgumentNullException.ThrowIfNull(alerts);
        ArgumentNullException.ThrowIfNull(scope);
        ArgumentNullException.ThrowIfNull(filter);
        ArgumentNullException.ThrowIfNull(readable);

        // One look-up by block, so each thing reads only its own block's alerts however many there are.
        var open = alerts
            .Where(alert => alert.ResolvedAt is null)
            .ToLookup(alert => (alert.Subject.Kind, alert.Subject.Name));

        var healthy = candidates
            .Where(candidate => readable.Contains(candidate.Target.Id.Kind))
            .Select(candidate => Row(candidate, ThingAlerts.Of(
                candidate.Target,
                open[(candidate.Target.Kind, candidate.Target.Name)],
                scope)))
            .Where(row => filter.Health.Keeps(HealthOf(row.Health), row.Silent))
            .ToList();

        var counts = new ThingCountsResponse(
            Count(healthy, readable, ThingKinds.Service),
            Count(healthy, readable, ThingKinds.Database),
            Count(healthy, readable, ThingKinds.Host),
            Count(healthy, readable, ThingKinds.Container),
            Count(healthy, readable, ThingKinds.Job),
            Count(healthy, readable, ThingKinds.Check));

        var ranked = ResourceRanking.Sort(
            healthy.Where(row => filter.Keeps(row.Kind)),
            ResourceRanking.Worst,
            row => row.Label,
            row => HealthOf(row.Health),
            row => row.Silent);

        return ResourcePage.Of(ranked, cursor, limit) is { } page
            ? new ThingListResponse(counts, page.Total, page.Items, page.Next)
            : null;
    }

    // A thing's row: its health and its worst alert, with the area of its page that alert lights.
    private static ThingListItemResponse Row(ThingCandidate candidate, IReadOnlyList<AlertState> open)
    {
        var target = candidate.Target;
        var worst = open
            .OrderByDescending(alert => alert.Severity)
            .ThenBy(alert => alert.OpenedAt)
            .FirstOrDefault();

        return new ThingListItemResponse(
            target.Id.ToString(),
            target.Id.Kind,
            target.Id.Name,
            candidate.Label,
            candidate.Detail,
            target.Environment,
            ThingAreas.HealthOfThing(open.Select(alert => alert.Severity)),
            candidate.Silent,
            open.Count(alert => alert.Severity == AlertSeverity.Critical),
            open.Count(alert => alert.Severity == AlertSeverity.Warning),
            worst?.Rule,
            worst is null ? null : ThingAreas.AreaOf(target.Id.Kind, target.Engine, worst.Rule),
            candidate.LastSeen);
    }

    private static int? Count(List<ThingListItemResponse> rows, IReadOnlySet<string> readable, string kind) =>
        readable.Contains(kind) ? rows.Count(row => row.Kind == kind) : null;

    private static BlockHealth HealthOf(string health) => health switch
    {
        ThingAreas.Critical => BlockHealth.Critical,
        ThingAreas.Warning => BlockHealth.Warning,
        _ => BlockHealth.Ok,
    };
}
