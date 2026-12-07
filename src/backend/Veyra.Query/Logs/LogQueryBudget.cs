using System.Globalization;
using Veyra.Core.LogQueries;
using Veyra.Core.Telemetry;

namespace Veyra.Query.Logs;

/// <summary>
/// Decides whether a measured log query may run: a query whose checked terms would step over more records than
/// <c>Query.MaxCheckedRecords</c> is refused with hints on how to narrow it (ADR 0060, section 3).
/// </summary>
internal static class LogQueryBudget
{
    private static readonly TimeSpan _hour = TimeSpan.FromHours(1);

    /// <summary>Refuses a query over the limit.</summary>
    /// <param name="query">The query, with its window and condition.</param>
    /// <param name="cost">What storage measured for it.</param>
    /// <param name="limit">The most records a query may check.</param>
    /// <param name="standingOf">
    /// Where a property stands in the choice of indexed properties (ADR 0063), so the hints say what Veyra will do;
    /// every property is taken as not yet asked for enough when it is left out.
    /// </param>
    /// <returns>The refusal, or <see langword="null"/> when the query may run.</returns>
    public static LogQueryRefusal? Check(
        LogQuery query,
        LogQueryCost cost,
        int limit,
        Func<string, LogPropertyStanding>? standingOf = null)
    {
        ArgumentNullException.ThrowIfNull(query);
        ArgumentNullException.ThrowIfNull(cost);

        if (cost.CheckedRecords <= limit)
        {
            return null;
        }

        var range = cost.Exact && cost.CheckedPerHour.Count > 0
            ? Fitting(cost.CheckedPerHour, limit)
            : Scaled(query.To - query.From, cost.CheckedRecords, limit);
        var hints = new List<string>();

        if (range is { } fits && fits < query.To - query.From)
        {
            hints.Add($"Narrow the range to the last {Describe(fits)}.");
        }

        var terms = query.Condition?.Terms().ToList() ?? [];

        if (query.Services is not { Count: > 0 } && terms.All(term => term.Field != LogQueryField.Service))
        {
            hints.Add("Add a service, such as service:orders.");
        }

        if (query.Condition is { } condition
            && LogQueryKinds.CheckedProperties(condition, query.IndexedProperties) is { Count: > 0 } keys)
        {
            var standings = keys
                .Select(key => standingOf?.Invoke(key)
                    ?? new LogPropertyStanding(key, LogPropertyState.NotYet, null, 0, 0, 0))
                .ToList();

            hints.AddRange(PropertyHints(standings));
        }

        if (query.Condition is { } negated && HasNegation(negated))
        {
            hints.Add("NOT and != test every record; name what you want instead, such as level>=warning.");
        }

        var count = cost.CheckedRecords.ToString("N0", CultureInfo.InvariantCulture);
        var title = string.Create(
            CultureInfo.InvariantCulture,
            $"This query would check {(cost.Exact ? string.Empty : "about ")}{count} records one by one; "
            + $"the most is {limit:N0}.");

        return new LogQueryRefusal(title, hints, cost.CheckedRecords, limit, range);
    }

    // What Veyra will do about each checked property (ADR 0063, section 6): one hint per property whose state has
    // figures, one per state for the others, in the order of the query.
    private static IEnumerable<string> PropertyHints(IReadOnlyList<LogPropertyStanding> standings)
    {
        foreach (var group in standings.GroupBy(standing => standing.State))
        {
            var names = group.Select(standing => standing.Name).ToList();
            var named = List(names);
            var them = names.Count == 1 ? "it" : "them";

            switch (group.Key)
            {
                case LogPropertyState.Building:
                    foreach (var standing in group)
                    {
                        yield return string.Create(
                            CultureInfo.InvariantCulture,
                            $"{standing.Name} is being indexed, newest day first: "
                            + $"{standing.DaysIndexed} of {standing.Days} days are ready.");
                    }

                    break;

                case LogPropertyState.IndexedAsOtherKind:
                    foreach (var standing in group)
                    {
                        yield return standing.Kind == LogPropertyKind.Number
                            ? $"{standing.Name} is indexed as a number, so a comparison with text or a prefix is "
                                + "checked line by line."
                            : $"{standing.Name} is indexed as text, so a comparison with a number is checked line by "
                                + "line.";
                    }

                    break;

                case LogPropertyState.NextInLine:
                    yield return $"{named} {(names.Count == 1 ? "is" : "are")} next in line to be indexed. "
                        + $"An Admin can pin {them} on Settings → Logs.";
                    break;

                case LogPropertyState.Forbidden:
                    yield return $"An Admin keeps {named} from being indexed.";
                    break;

                case LogPropertyState.Off:
                    yield return $"Automatic indexing is off. An Admin can pin {named} on Settings → Logs.";
                    break;

                default:
                    yield return $"Veyra indexes {named} once queries ask for {them} on 2 days of a week, "
                        + "or 3 are refused in one day.";
                    break;
            }
        }
    }

    // From the counts, newest hour first: the whole hours that fit, or the minutes of the newest hour that would.
    private static TimeSpan? Fitting(IReadOnlyList<long> perHour, int limit)
    {
        long sum = 0;
        var hours = 0;

        while (hours < perHour.Count && sum + perHour[hours] <= limit)
        {
            sum += perHour[hours];
            hours++;
        }

        if (hours > 0)
        {
            return _hour * hours;
        }

        var minutes = (int)(60L * limit / perHour[0]);

        return minutes > 0 ? TimeSpan.FromMinutes(minutes) : null;
    }

    // From an estimate, the records are taken as spread evenly over the window.
    private static TimeSpan? Scaled(TimeSpan window, long checkedRecords, int limit)
    {
        var fits = window * ((double)limit / checkedRecords);

        if (fits >= _hour)
        {
            return _hour * Math.Floor(fits / _hour);
        }

        var minutes = Math.Floor(fits.TotalMinutes);

        return minutes >= 1 ? TimeSpan.FromMinutes(minutes) : null;
    }

    private static string Describe(TimeSpan range) => range switch
    {
        { TotalHours: 1 } => "hour",
        { TotalHours: >= 1 } => string.Create(CultureInfo.InvariantCulture, $"{range.TotalHours:0} hours"),
        { TotalMinutes: 1 } => "minute",
        _ => string.Create(CultureInfo.InvariantCulture, $"{range.TotalMinutes:0} minutes"),
    };

    private static string List(List<string> names) => names.Count switch
    {
        1 => names[0],
        2 => $"{names[0]} and {names[1]}",
        _ => $"{string.Join(", ", names.Take(names.Count - 1))}, and {names[^1]}",
    };

    private static bool HasNegation(LogQueryNode node) => node switch
    {
        LogQueryNot => true,
        LogQueryAnd and => and.Operands.Any(HasNegation),
        LogQueryOr or => or.Operands.Any(HasNegation),
        LogQueryTerm term => term.Op == LogQueryTerm.IsNot,
        _ => false,
    };
}
