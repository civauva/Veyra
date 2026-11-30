namespace Veyra.Core.Flow;

/// <summary>
/// How big the database and the traces are, for the Data flow screen (ADR 0045). Logs and metrics already tell their
/// own size (<c>ILogStorageUsage</c>, <c>IMetricSearch</c>). The Storage module implements it.
/// </summary>
public interface IStorageSizes
{
    /// <summary>Reads the sizes; an implementation may answer from a copy up to a minute old.</summary>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The sizes.</returns>
    Task<StorageSizes> GetAsync(CancellationToken cancellationToken);
}
