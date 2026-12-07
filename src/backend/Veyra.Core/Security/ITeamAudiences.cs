namespace Veyra.Core.Security;

/// <summary>
/// The teams as audiences of alert messages (ADR 0065). The Access module owns teams and answers from its access
/// cache; the Alerting module asks here, so it never references Access, and queueing a message reads no table of
/// Access.
/// </summary>
public interface ITeamAudiences
{
    /// <summary>
    /// A number that changes whenever a team, its members, or what it sees changes, so a cache of audiences outside
    /// Access knows to read them again at once instead of waiting for its entries to expire.
    /// </summary>
    long Version { get; }

    /// <summary>What one team sees, as it is now.</summary>
    /// <param name="teamId">The team's ID.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>
    /// The team's audience, or <see langword="null"/> when the team is gone, so its channels hear nothing.
    /// </returns>
    Task<TeamAudience?> FindAsync(Guid teamId, CancellationToken cancellationToken);
}
