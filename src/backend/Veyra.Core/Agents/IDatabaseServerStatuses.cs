namespace Veyra.Core.Agents;

/// <summary>
/// Offers the state of every database server Veyra's agents read to other modules (VEY-249), told as the Settings
/// screen tells it, so an alert that a server stopped reporting says the same reason.
/// </summary>
public interface IDatabaseServerStatuses
{
    /// <summary>Lists every SQL Server and PostgreSQL server set up on Settings, with its state.</summary>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The servers, in no particular order.</returns>
    Task<IReadOnlyList<DatabaseServerStatus>> ListAsync(CancellationToken cancellationToken);
}
