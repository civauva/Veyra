namespace Veyra.Query.Routes;

/// <summary>
/// The order of the Routes table (ADR 0058): a column, with a minus in front for descending. The server sorts, so the
/// browser never re-sorts rows.
/// </summary>
internal sealed class RouteSort
{
    private static readonly HashSet<string> _columns =
        new(["route", "requests", "errors", "p50", "p95", "p99", "share"], StringComparer.Ordinal);

    private RouteSort(string column, bool descending)
    {
        Column = column;
        Descending = descending;
    }

    /// <summary>The slowest first, as the sketches show the table.</summary>
    public static RouteSort Default { get; } = new("p95", true);

    /// <summary>The column: <c>route</c>, <c>requests</c>, <c>errors</c>, <c>p50</c>, <c>p95</c>, <c>p99</c>, or <c>share</c>.</summary>
    public string Column { get; }

    /// <summary>Whether the largest come first.</summary>
    public bool Descending { get; }

    /// <summary>The order as it is asked for and answered, such as <c>-p95</c>.</summary>
    public string Name => Descending ? "-" + Column : Column;

    /// <summary>Reads an order from a request.</summary>
    /// <param name="text">The order; null or empty for <see cref="Default"/>.</param>
    /// <param name="sort">The order, or null when the text names no column.</param>
    /// <returns>Whether the text is an order.</returns>
    public static bool TryParse(string? text, out RouteSort? sort)
    {
        if (string.IsNullOrEmpty(text))
        {
            sort = Default;

            return true;
        }

        var descending = text.StartsWith('-');
        var column = descending ? text[1..] : text;
        sort = _columns.Contains(column) ? new RouteSort(column, descending) : null;

        return sort is not null;
    }
}
