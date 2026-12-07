namespace Veyra.Core.Security;

/// <summary>
/// People as audiences of their own alert messages (ADR 0065). The Access module owns accounts and teams and answers;
/// the Alerting module asks here when it decides who hears an incident and when it sends, so it never references
/// Access.
/// </summary>
public interface IPeopleAudiences
{
    /// <summary>What one person hears, as their account and teams are now.</summary>
    /// <param name="userId">The person's user ID.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>
    /// The person's audience, or <see langword="null"/> when the account is gone, so their channel and follows can be
    /// removed.
    /// </returns>
    Task<PersonAudience?> FindAsync(Guid userId, CancellationToken cancellationToken);
}
