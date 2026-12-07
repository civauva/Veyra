using Veyra.Core.Security;

namespace Veyra.Access.Teams;

/// <summary>
/// Answers the Alerting module which blocks a team sees (ADR 0065), from the access cache, so deciding which team
/// channels hear an incident reads no table of Access once a team is known.
/// </summary>
/// <param name="cache">The teams as they are now.</param>
/// <param name="systems">
/// The blocks of each system of the topology catalog, for a team that lists systems; <see langword="null"/> where the
/// Query module is not registered, as in module tests, and then systems resolve to nothing.
/// </param>
internal sealed class TeamAudiences(AccessCache cache, ISystemBlocks? systems = null) : ITeamAudiences
{
    /// <inheritdoc />
    public long Version => cache.Version;

    /// <inheritdoc />
    public async Task<TeamAudience?> FindAsync(Guid teamId, CancellationToken cancellationToken)
    {
        if (await cache.TeamAsync(teamId, cancellationToken) is not { } team)
        {
            return null;
        }

        var environments = team.Environments?.ToHashSet(StringComparer.Ordinal);
        var blocks = team.Blocks?.ToHashSet(StringComparer.Ordinal);

        // Systems are resolved as the catalog has them now, as for a person's request (ADR 0047).
        var named = blocks?.Any(block => block.StartsWith(ReadScope.SystemPrefix, StringComparison.Ordinal)) == true;
        var resolved = named && systems is not null ? await systems.BlocksBySystemAsync(cancellationToken) : null;

        return new TeamAudience(
            team.Id,
            team.Name,
            ReadScope.Of(environments, blocks, resolved),
            team.Areas.GetValueOrDefault(AccessArea.Alerts) >= AreaLevel.View);
    }
}
