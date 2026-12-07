using Veyra.Access.Teams;
using Veyra.Core.Security;

namespace Veyra.Access.Users;

/// <summary>
/// Answers the Alerting module where a person's own messages go and what they may hear (ADR 0065): their account as
/// it is now, and the access their role and teams give them (ADR 0047).
/// </summary>
/// <remarks>
/// The account is read each time, by its key, so a changed address or a switched-off account counts at once; the
/// access comes from the access cache. Alerting keeps what it asked for its decisions in memory for a minute, and
/// asks again when it sends, so queueing a message reads no table of Access.
/// </remarks>
/// <param name="users">The accounts.</param>
/// <param name="cache">Each person's access.</param>
/// <param name="systems">
/// The blocks of each system of the topology catalog, for teams that list systems; <see langword="null"/> where the
/// Query module is not registered, and then systems resolve to nothing.
/// </param>
internal sealed class PeopleAudiences(UserStore users, AccessCache cache, ISystemBlocks? systems = null)
    : IPeopleAudiences
{
    /// <inheritdoc />
    public async Task<PersonAudience?> FindAsync(Guid userId, CancellationToken cancellationToken)
    {
        if (await users.FindByIdAsync(userId, cancellationToken) is not { } user)
        {
            return null;
        }

        var access = await cache.ForAsync(user, cancellationToken);

        if (access.NamesSystems)
        {
            access = access.WithSystems(
                systems is null
                    ? new Dictionary<string, IReadOnlySet<string>>()
                    : await systems.BlocksBySystemAsync(cancellationToken));
        }

        return new PersonAudience(
            user.Id,
            user.Email,
            user.DisplayName,
            user.TimeZone,
            !user.Disabled,
            access.Scope,
            access.May(AccessArea.Alerts, AreaLevel.View));
    }
}
