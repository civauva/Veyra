using Veyra.Core.Security;

namespace Veyra.Query.Topology.Catalog;

/// <summary>
/// Which blocks each system holds, from the topology catalog (ADR 0043), for the teams that list systems (ADR 0047).
/// Read once and kept in memory, as every request of such a person asks; forgotten when the catalog is saved, so a
/// block moved into a system is seen on the next request.
/// </summary>
/// <param name="catalog">The saved catalog.</param>
internal sealed class CatalogSystemBlocks(TopologyCatalogStore catalog) : ISystemBlocks
{
    private Task<IReadOnlyDictionary<string, IReadOnlySet<string>>>? _known;

    /// <inheritdoc />
    public Task<IReadOnlyDictionary<string, IReadOnlySet<string>>> BlocksBySystemAsync(
        CancellationToken cancellationToken)
    {
        var known = _known;

        if (known is null || known.IsFaulted || known.IsCanceled)
        {
            // The read belongs to every request that waits for it, so no single caller can cancel it.
            known = ReadAsync();
            _known = known;
        }

        return known.WaitAsync(cancellationToken);
    }

    /// <summary>Forgets what was read, after the catalog was saved.</summary>
    public void Forget() => _known = null;

    /// <summary>Groups a catalog's blocks by the system they belong to.</summary>
    /// <param name="saved">The catalog.</param>
    /// <returns>Each system's blocks by topology ID, keyed by its ID; a system without blocks is empty.</returns>
    internal static IReadOnlyDictionary<string, IReadOnlySet<string>> Group(TopologyCatalog saved)
    {
        ArgumentNullException.ThrowIfNull(saved);

        var systems = saved.Systems.ToDictionary(
            system => system.Id,
            system => (IReadOnlySet<string>)saved.Nodes
                .Where(node => node.System == system.Id)
                .Select(node => node.Id)
                .ToHashSet(StringComparer.Ordinal),
            StringComparer.Ordinal);

        return systems;
    }

    private async Task<IReadOnlyDictionary<string, IReadOnlySet<string>>> ReadAsync() =>
        Group(await catalog.GetAsync(CancellationToken.None));
}
