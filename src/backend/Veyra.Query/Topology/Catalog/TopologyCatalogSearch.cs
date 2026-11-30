namespace Veyra.Query.Topology.Catalog;

/// <summary>
/// The search of Settings → Topology (ADR 0046), on the server as every filter is: the systems whose name holds the
/// words, the blocks whose ID holds them, and the connections whose ends or note hold them.
/// </summary>
internal static class TopologyCatalogSearch
{
    /// <summary>Keeps the rows that match a search, whatever their case.</summary>
    /// <param name="catalog">The catalog.</param>
    /// <param name="search">The words; the whole catalog when blank.</param>
    /// <returns>The catalog with only the matching rows, and its version and who saved it.</returns>
    public static TopologyCatalog Filter(TopologyCatalog catalog, string? search)
    {
        ArgumentNullException.ThrowIfNull(catalog);

        if (string.IsNullOrWhiteSpace(search))
        {
            return catalog;
        }

        var words = search.Trim();

        bool Holds(string? text) => text?.Contains(words, StringComparison.OrdinalIgnoreCase) == true;

        return catalog with
        {
            Systems = [.. catalog.Systems.Where(system => Holds(system.Name))],
            Nodes = [.. catalog.Nodes.Where(node => Holds(node.Id))],
            Edges = [.. catalog.Edges.Where(edge => Holds(edge.From) || Holds(edge.To) || Holds(edge.Note))],
        };
    }
}
