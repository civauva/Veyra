using Veyra.Core.Activity;
using Veyra.Query.Waits.Api;

namespace Veyra.Query.Waits;

/// <summary>
/// The order of the statements that waited: a column, with a minus in front for descending. The server sorts, so the
/// browser never re-sorts rows.
/// </summary>
internal sealed class WaitSort
{
    private static readonly Dictionary<string, Func<WaitedStatementResponse, double?>> _columns =
        new(StringComparer.Ordinal)
        {
            ["waited"] = row => row.WaitedSeconds,
            ["runs"] = row => row.Runs,
            ["average"] = row => row.AverageWaitMs,
            ["longest"] = row => row.LongestWaitMs,
            ["sessions"] = row => row.Sessions,
            ["plans"] = row => row.Plans.Count,
        };

    private WaitSort(string column, bool descending)
    {
        Column = column;
        Descending = descending;
    }

    /// <summary>The longest waited first.</summary>
    public static WaitSort Default { get; } = new("waited", true);

    /// <summary>The column: <c>waited</c>, <c>runs</c>, <c>average</c>, <c>longest</c>, <c>sessions</c>, or <c>plans</c>.</summary>
    public string Column { get; }

    /// <summary>Whether the largest come first.</summary>
    public bool Descending { get; }

    /// <summary>The order as it is asked for and answered, such as <c>-waited</c>.</summary>
    public string Name => Descending ? "-" + Column : Column;

    /// <summary>
    /// The order as the live view's reads sort and cut by it, or null for runs and the average wait per run, which
    /// come from the statements' own figures and are ranked by <see cref="Top"/>.
    /// </summary>
    public WaitedOrder? Stored => Column switch
    {
        "waited" => new WaitedOrder(WaitedColumn.Waited, Descending),
        "longest" => new WaitedOrder(WaitedColumn.Longest, Descending),
        "sessions" => new WaitedOrder(WaitedColumn.Sessions, Descending),
        "plans" => new WaitedOrder(WaitedColumn.Plans, Descending),
        _ => null,
    };

    /// <summary>Reads an order from a request.</summary>
    /// <param name="text">The order; null or empty for <see cref="Default"/>.</param>
    /// <param name="sort">The order, or null when the text names no column.</param>
    /// <returns>Whether the text is an order.</returns>
    public static bool TryParse(string? text, out WaitSort? sort)
    {
        if (string.IsNullOrEmpty(text))
        {
            sort = Default;

            return true;
        }

        var descending = text.StartsWith('-');
        var column = descending ? text[1..] : text;
        sort = _columns.ContainsKey(column) ? new WaitSort(column, descending) : null;

        return sort is not null;
    }

    /// <summary>
    /// The statements first by runs or by the average wait per run, of every statement that waited, as
    /// <see cref="Apply"/> orders their rows: those without runs last either way, then by the query hash.
    /// </summary>
    /// <param name="waited">Each statement's time waited.</param>
    /// <param name="runs">Each statement's runs over the same window; one that did not run is missing.</param>
    /// <param name="limit">The most statements.</param>
    /// <returns>The query hashes, the first first.</returns>
    public IReadOnlyList<string> Top(
        IReadOnlyDictionary<string, TimeSpan> waited,
        IReadOnlyDictionary<string, long> runs,
        int limit)
    {
        ArgumentNullException.ThrowIfNull(waited);
        ArgumentNullException.ThrowIfNull(runs);

        double? Key(string hash)
        {
            if (!runs.TryGetValue(hash, out var ran) || ran <= 0)
            {
                return null;
            }

            return Column == "average" ? waited[hash].TotalMilliseconds / ran : ran;
        }

        var withFigure = waited.Keys.OrderBy(hash => Key(hash) is null);
        var ordered = Descending ? withFigure.ThenByDescending(Key) : withFigure.ThenBy(Key);

        return [.. ordered.ThenBy(hash => hash, StringComparer.Ordinal).Take(limit)];
    }

    /// <summary>Orders rows: those without the figure last either way, then by the query hash or command.</summary>
    /// <param name="rows">The rows.</param>
    /// <returns>The rows in order.</returns>
    public IEnumerable<WaitedStatementResponse> Apply(IEnumerable<WaitedStatementResponse> rows)
    {
        var key = _columns[Column];
        var withFigure = rows.OrderBy(row => key(row) is null);
        var ordered = Descending ? withFigure.ThenByDescending(key) : withFigure.ThenBy(key);

        return ordered
            .ThenBy(row => row.QueryHash, StringComparer.Ordinal)
            .ThenBy(row => row.Command, StringComparer.Ordinal);
    }
}
