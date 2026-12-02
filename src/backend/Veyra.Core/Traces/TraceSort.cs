namespace Veyra.Core.Traces;

/// <summary>
/// How the trace list is ordered (VEY-165, ADR 0057): a column and a direction. The address spells it as the column's
/// name, with a minus in front for descending, such as <c>-duration</c>; <c>newest</c> and <c>worst</c>, the orders
/// of ADR 0029, stay as names of <c>-start</c> and <c>-status</c>.
/// </summary>
/// <param name="Key">The column.</param>
/// <param name="Descending">Whether the largest, latest, failed, or last in the alphabet comes first.</param>
public sealed record TraceSort(TraceSortKey Key, bool Descending)
{
    /// <summary>Newest first: the list's default order.</summary>
    public static TraceSort Newest { get; } = new(TraceSortKey.Start, true);

    /// <summary>Worst first: failed traces, then the slowest (ADR 0029).</summary>
    public static TraceSort Worst { get; } = new(TraceSortKey.Status, true);

    /// <summary>
    /// Whether the order is applied among the newest traces of the window only, because no index holds it: the span
    /// count is known per trace, not per root span, so it cannot be read in order across a whole window.
    /// </summary>
    public bool ReadsNewest => Key == TraceSortKey.Spans;

    /// <summary>The order as the address spells it, for example <c>-duration</c>.</summary>
    public string Value => (Descending ? "-" : "") + Name(Key);

    /// <summary>Reads an order from the address.</summary>
    /// <param name="text">The text, or <see langword="null"/> for the default, newest first.</param>
    /// <param name="sort">The order, when the text names one.</param>
    /// <returns>Whether the text names an order.</returns>
    public static bool TryParse(string? text, out TraceSort? sort)
    {
        sort = text switch
        {
            null or "newest" => Newest,
            "worst" => Worst,
            _ => null,
        };

        if (sort is not null || text is null)
        {
            return sort is not null;
        }

        var descending = text.StartsWith('-');
        var name = descending ? text[1..] : text;
        var key = Enum.GetValues<TraceSortKey>().Cast<TraceSortKey?>().FirstOrDefault(one => Name(one!.Value) == name);

        if (key is { } found)
        {
            sort = new TraceSort(found, descending);
        }

        return sort is not null;
    }

    private static string Name(TraceSortKey key) => key switch
    {
        TraceSortKey.Start => "start",
        TraceSortKey.Duration => "duration",
        TraceSortKey.Status => "status",
        TraceSortKey.Name => "name",
        TraceSortKey.Service => "service",
        _ => "spans",
    };
}
