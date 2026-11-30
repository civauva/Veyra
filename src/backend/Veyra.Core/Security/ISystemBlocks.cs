namespace Veyra.Core.Security;

/// <summary>
/// Which blocks each system of the topology catalog holds (ADR 0043, ADR 0047): a team that lists a system sees every
/// block the catalog puts in it, now and later. The Query module keeps the catalog and answers; Access resolves a
/// person's systems with it on each request, so it never references Query.
/// </summary>
public interface ISystemBlocks
{
    /// <summary>The blocks of every system.</summary>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>
    /// Each system's blocks, by topology ID, keyed by the system's ID; a system without blocks is empty.
    /// </returns>
    Task<IReadOnlyDictionary<string, IReadOnlySet<string>>> BlocksBySystemAsync(CancellationToken cancellationToken);
}
