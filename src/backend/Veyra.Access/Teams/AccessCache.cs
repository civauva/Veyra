using System.Collections.Concurrent;
using Veyra.Access.Users;
using Veyra.Core.Security;

namespace Veyra.Access.Teams;

/// <summary>
/// Keeps each person's computed access in memory until a team changes (ADR 0047), so a request costs no extra query.
/// Their role and auditor flag are part of the key, so a change to either is seen at once; any change to a team or
/// its members forgets every person's access, which is cheap, as teams change rarely.
/// </summary>
/// <param name="teams">The teams.</param>
internal sealed class AccessCache(TeamStore teams)
{
    private readonly ConcurrentDictionary<(Guid User, VeyraRole Role, bool Auditor), CallerAccess> _known = new();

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

    /// <summary>Forgets every person's access, after a team or its members changed.</summary>
    public void Forget() => _known.Clear();
}
