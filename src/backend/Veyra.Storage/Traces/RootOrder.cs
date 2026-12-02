using Veyra.Core.Traces;

namespace Veyra.Storage.Traces;

/// <summary>
/// An order of the trace list in SQL (ADR 0057): its keys as the root-span index that holds it is made, and the keys
/// that break ties within the first, when those run the other way.
/// </summary>
/// <param name="Keys">The keys, compared one way with a single row comparison when there are no ties.</param>
/// <param name="Ties">
/// The keys that break ties within the first key, newest first when the order is ascending; empty for the orders whose
/// keys all run one way.
/// </param>
/// <param name="By">The <c>ORDER BY</c> list.</param>
internal sealed record RootOrder(string[] Keys, string[] Ties, string By)
{
    /// <summary>The key of the status order: failed first when descending.</summary>
    public const string Failed = "(status = 2)";

    private static readonly string[] _newestTies = ["start_time", "span_id"];

    /// <summary>The order in SQL.</summary>
    /// <param name="sort">The order.</param>
    /// <returns>Its keys and its <c>ORDER BY</c> list.</returns>
    public static RootOrder Of(TraceSort sort)
    {
        ArgumentNullException.ThrowIfNull(sort);

        string[] keys = sort.Key switch
        {
            TraceSortKey.Start => ["start_time", "span_id"],
            TraceSortKey.Duration => ["duration_us", "trace_id", "span_id"],
            TraceSortKey.Status => [Failed, "duration_us", "trace_id", "span_id"],
            TraceSortKey.Name => ["name"],
            TraceSortKey.Service => ["service_name"],
            _ => ["spans"],
        };

        if (keys.Length > 1)
        {
            var way = sort.Descending ? " DESC" : "";

            return new RootOrder(keys, [], string.Join(", ", keys.Select(key => key + way)));
        }

        // Within one name, service, or count the newest come first when ascending, as the indexes hold them; the
        // descending order is the exact reverse, so one index reads both.
        var by = sort.Descending
            ? $"{keys[0]} DESC, start_time, span_id"
            : $"{keys[0]}, start_time DESC, span_id DESC";

        return new RootOrder(keys, _newestTies, by);
    }
}
