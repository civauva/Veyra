using System.Collections.Concurrent;
using Veyra.Access.Users;
using Veyra.Core.Security;

namespace Veyra.Access.Teams;

/// <summary>
/// Keeps each person's computed access, and each team, in memory until a team changes (ADR 0047), so a request costs
/// no extra query, and neither does deciding which team channels hear an incident (ADR 0065). Their role and auditor
/// flag are part of the key, so a change to either is seen at once; any change to a team or its members forgets
/// everything, which is cheap, as teams change rarely.
/// </summary>
/// <param name="teams">The teams.</param>
internal sealed class AccessCache(TeamStore teams)
{
    private readonly ConcurrentDictionary<(Guid User, VeyraRole Role, bool Auditor), CallerAccess> _known = new();

    // A team that is gone is kept as null, so asking about a deleted team's channels reads nothing either.
    private readonly ConcurrentDictionary<Guid, Team?> _teams = new();

    private long _version;

    /// <summary>
    /// Changes every time the cache forgets, so caches built on it in other modules know teams changed.
    /// </summary>
    public long Version => Interlocked.Read(ref _version);

    /// <summary>A person's access, read from their teams when it is not known yet.</summary>
    /// <param name="user">The person.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>Their access.</returns>
    public async ValueTask<CallerAccess> ForAsync(AccessUser user, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(user);

        var key = (user.Id, user.Role, user.Auditor);

        if (_known.TryGetValue(key, out var known))
        {
            return known;
        }

        var access = AccessGrants.Combine(user.Role, user.Auditor, await teams.ForUserAsync(user.Id, cancellationToken));
        _known[key] = access;

        return access;
    }

    /// <summary>A team, read from the database when it is not known yet.</summary>
    /// <param name="id">The team's ID.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The team, or <see langword="null"/> when there is none with this ID.</returns>
    public async ValueTask<Team?> TeamAsync(Guid id, CancellationToken cancellationToken)
    {
        if (_teams.TryGetValue(id, out var known))
        {
            return known;
        }

        var team = await teams.FindAsync(id, cancellationToken);
        _teams[id] = team;

        return team;
    }

    /// <summary>Forgets every person's access and every team, after a team or its members changed.</summary>
    public void Forget()
    {
        _known.Clear();
        _teams.Clear();
        Interlocked.Increment(ref _version);
    }
}
