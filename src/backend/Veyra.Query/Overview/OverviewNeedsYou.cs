using Veyra.Core.Things;
using Veyra.Query.Overview.Api;
using Veyra.Query.Things.Api;

namespace Veyra.Query.Overview;

/// <summary>
/// What needs you on the Simple Overview (ADR 0082), from Inventory's list of every thing (ADR 0058). Pure; tested
/// without a database.
/// </summary>
/// <remarks>
/// The list is ranked worst first: critical things, warnings, silent things, then the rest. What needs you is the
/// same set Inventory's Simple list asks for with <c>health=critical,warning,silent</c>; the rest are fine. Splitting
/// one whole read gives both the rows and the counts of the fine from the same moment, for the cost of one read.
/// </remarks>
internal static class OverviewNeedsYou
{
    /// <summary>Splits every thing into what needs you and the fine.</summary>
    /// <param name="every">Every thing the person sees, worst first, with each kind counted; not paged.</param>
    /// <param name="rows">The most rows the tile shows.</param>
    /// <returns>The worst things that need you, how many do, and how many of each kind are fine.</returns>
    public static OverviewNeedsYouResponse Of(ThingListResponse every, int rows)
    {
        ArgumentNullException.ThrowIfNull(every);
        ArgumentOutOfRangeException.ThrowIfNegative(rows);

        var needing = every.Items.Where(NeedsYou).ToList();
        var fine = every.Items.Where(item => !NeedsYou(item)).ToList();

        int? Fine(int? listed, string kind) => listed is null ? null : fine.Count(item => item.Kind == kind);

        return new OverviewNeedsYouResponse(
            needing.Count,
            [.. needing.Take(rows)],
            new ThingCountsResponse(
                Fine(every.Counts.Services, ThingKinds.Service),
                Fine(every.Counts.Databases, ThingKinds.Database),
                Fine(every.Counts.Hosts, ThingKinds.Host),
                Fine(every.Counts.Containers, ThingKinds.Container),
                Fine(every.Counts.Jobs, ThingKinds.Job),
                Fine(every.Counts.Checks, ThingKinds.Check)));
    }

    /// <summary>
    /// Whether a thing needs you: an open critical alert or warning, or silence. Advice never counts (ADR 0061), so a
    /// thing with only advice is fine.
    /// </summary>
    /// <param name="item">The thing's row.</param>
    /// <returns><see langword="true"/> when it needs you.</returns>
    public static bool NeedsYou(ThingListItemResponse item)
    {
        ArgumentNullException.ThrowIfNull(item);

        return item.Silent || item.Health is ThingAreas.Critical or ThingAreas.Warning;
    }
}
