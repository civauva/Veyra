using System.Globalization;
using Veyra.Core.LogQueries;

namespace Veyra.Storage.Logs;

/// <summary>
/// Chooses the indexed properties from the queries people run (ADR 0063, section 2). It reads only what it is given,
/// so the rules are tested without a database; <see cref="LogIndexedProperties"/> feeds it once an hour and applies
/// what it decides.
/// </summary>
/// <remarks>
/// The rules lean towards keeping what is indexed: building a property's index on every day takes hours of background
/// work, so a candidate replaces an automatic property only when it is clearly stronger, and at most once a day.
/// </remarks>
internal static class LogPropertyChooser
{
    /// <summary>The days of the last week on which a property must be searched to qualify.</summary>
    public const int QualifyingDays = 2;

    /// <summary>The refusals in one day that qualify a property at once.</summary>
    public const int QualifyingRefusals = 3;

    /// <summary>The days the ranking looks back over.</summary>
    public const int WindowDays = 7;

    /// <summary>The days an automatic property may go unused before it is dropped, and the days of uses kept.</summary>
    public const int UnusedDays = 30;

    private static readonly TimeSpan _day = TimeSpan.FromDays(1);

    /// <summary>Adds up the uses of each property.</summary>
    /// <param name="uses">The days of uses, of the last 30 days or more.</param>
    /// <param name="today">Today, in UTC.</param>
    /// <returns>Each property used in the last 30 days, best-ranked first.</returns>
    public static IReadOnlyList<LogPropertyDemand> Demand(IEnumerable<LogPropertyUseRow> uses, DateOnly today)
    {
        ArgumentNullException.ThrowIfNull(uses);

        var weekStart = today.AddDays(1 - WindowDays);
        var kept = today.AddDays(1 - UnusedDays);

        return uses
            .Where(use => use.Day >= kept && use.Day <= today && use.Queries > 0)
            .GroupBy(use => use.Name, StringComparer.Ordinal)
            .Select(property =>
            {
                var week = property.Where(use => use.Day >= weekStart).ToList();
                var number = property.Where(use => use.Kind == LogPropertyKind.Number).Sum(use => (long)use.Queries);
                var text = property.Where(use => use.Kind == LogPropertyKind.Text).Sum(use => (long)use.Queries);

                return new LogPropertyDemand(
                    property.Key,
                    number > text ? LogPropertyKind.Number : LogPropertyKind.Text,
                    week.Select(use => use.Day).Distinct().Count(),
                    week.Sum(use => (long)use.Queries),
                    week.GroupBy(use => use.Day).Select(day => day.Sum(use => use.Refusals)).DefaultIfEmpty().Max(),
                    week.Sum(use => use.CheckedRecords),
                    property.Max(use => use.Day));
            })
            .OrderByDescending(demand => demand.DaysUsed)
            .ThenByDescending(demand => demand.Queries)
            .ThenBy(demand => demand.Name, StringComparer.Ordinal)
            .ToList();
    }

    /// <summary>Decides what to index and what to drop.</summary>
    /// <param name="chosen">The properties indexed now, pinned and automatic.</param>
    /// <param name="demand">What queries asked of each property, from <see cref="Demand"/>.</param>
    /// <param name="forbidden">The properties an Admin forbade.</param>
    /// <param name="budget">
    /// How many properties may be indexed; pinned ones count first; 0 turns the choice off.
    /// </param>
    /// <param name="now">The time of the run.</param>
    /// <param name="lastReplacement">When a property last replaced another, if ever.</param>
    /// <returns>The changes, and the qualified properties left waiting.</returns>
    public static LogPropertyChoices Choose(
        IReadOnlyList<LogPropertyChosen> chosen,
        IReadOnlyList<LogPropertyDemand> demand,
        IReadOnlySet<string> forbidden,
        int budget,
        DateTimeOffset now,
        DateTimeOffset? lastReplacement)
    {
        ArgumentNullException.ThrowIfNull(chosen);
        ArgumentNullException.ThrowIfNull(demand);
        ArgumentNullException.ThrowIfNull(forbidden);

        var today = DateOnly.FromDateTime(now.UtcDateTime);
        var byName = demand.ToDictionary(property => property.Name, StringComparer.Ordinal);
        var slots = Math.Max(0, Math.Min(budget, LogPropertyNames.Most) - chosen.Count(property => property.Pinned));
        var dropped = new List<LogPropertyDrop>();
        var kept = new List<LogPropertyChosen>();

        foreach (var property in chosen.Where(property => !property.Pinned))
        {
            var lastUsed = byName.TryGetValue(property.Name, out var used)
                ? used.LastUsed
                : DateOnly.FromDateTime(property.AddedAt.UtcDateTime);

            if (forbidden.Contains(property.Name))
            {
                dropped.Add(new LogPropertyDrop(property.Name, "An Admin forbade it."));
            }
            else if (lastUsed <= today.AddDays(-UnusedDays))
            {
                dropped.Add(new LogPropertyDrop(property.Name, $"Not searched for {UnusedDays} days."));
            }
            else
            {
                kept.Add(property);
            }
        }

        // Strongest first, so the weakest is last when the budget is full.
        kept = kept
            .OrderByDescending(property => Strength(byName, property.Name))
            .ThenBy(property => property.AddedAt)
            .ToList();

        while (kept.Count > slots)
        {
            var weakest = kept[^1];
            kept.RemoveAt(kept.Count - 1);
            dropped.Add(new LogPropertyDrop(
                weakest.Name,
                budget <= 0
                    ? "Automatic indexing is off."
                    : string.Create(
                        CultureInfo.InvariantCulture,
                        $"Over the budget of {budget} indexed {(budget == 1 ? "property" : "properties")}.")));
        }

        var indexed = chosen.Select(property => property.Name).ToHashSet(StringComparer.Ordinal);
        var candidates = demand
            .Where(property => property.Qualifies && !indexed.Contains(property.Name)
                && !forbidden.Contains(property.Name))
            .ToList();
        var added = candidates
            .Take(slots - kept.Count)
            .Select(property => new LogPropertyAddition(property.Name, property.Kind, Reason(property), null))
            .ToList();
        var waiting = candidates.Skip(added.Count).ToList();

        if (waiting.Count > 0 && kept.Count > 0 && added.Count == 0
            && (lastReplacement is null || now - lastReplacement >= _day))
        {
            var best = waiting[0];
            var weakest = kept[^1];
            var (weakestDays, weakestQueries) = Strength(byName, weakest.Name);

            if (now - weakest.AddedAt >= _day && best.DaysUsed >= weakestDays && best.Queries >= 2 * weakestQueries)
            {
                dropped.Add(new LogPropertyDrop(weakest.Name, $"Replaced by {best.Name}, searched more."));
                added.Add(new LogPropertyAddition(best.Name, best.Kind, Reason(best), weakest.Name));
                waiting.RemoveAt(0);
            }
        }

        return new LogPropertyChoices(added, dropped, waiting);
    }

    private static (int Days, long Queries) Strength(
        Dictionary<string, LogPropertyDemand> demand,
        string name) =>
        demand.TryGetValue(name, out var property) ? (property.DaysUsed, property.Queries) : (0, 0);

    private static string Reason(LogPropertyDemand property) =>
        property.DaysUsed >= QualifyingDays
            ? string.Create(
                CultureInfo.InvariantCulture,
                $"Searched on {property.DaysUsed} of the last {WindowDays} days, "
                + $"in {property.Queries} {(property.Queries == 1 ? "query" : "queries")}.")
            : string.Create(CultureInfo.InvariantCulture, $"Refused {property.MostRefusals} times in one day.");
}
