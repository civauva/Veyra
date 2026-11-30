using Veyra.Access.Users;
using Veyra.Core.Audit;
using Veyra.Core.Security;

namespace Veyra.Access.Teams;

/// <summary>
/// Every change to teams and their members (ADR 0047): checked against <see cref="TeamRules"/>, written to the audit
/// trail (ADR 0041), and applied on everyone's next request by forgetting the access computed so far.
/// </summary>
/// <param name="store">The teams.</param>
/// <param name="users">The people, to name them in the trail.</param>
/// <param name="cache">The access computed per person.</param>
/// <param name="audit">The audit trail.</param>
/// <param name="clock">The time of a change.</param>
internal sealed class TeamService(
    TeamStore store,
    UserStore users,
    AccessCache cache,
    IAuditWriter audit,
    TimeProvider clock)
{
    /// <summary>Every team with its members.</summary>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The teams.</returns>
    public Task<IReadOnlyList<TeamWithMembers>> ListAsync(CancellationToken cancellationToken) =>
        store.ListAsync(cancellationToken);

    /// <summary>A person's teams.</summary>
    /// <param name="userId">The person's ID.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>Their teams.</returns>
    public Task<IReadOnlyList<Team>> ForUserAsync(Guid userId, CancellationToken cancellationToken) =>
        store.ForUserAsync(userId, cancellationToken);

    /// <summary>Makes a team.</summary>
    /// <param name="team">The team; its ID and built-in flag are ignored.</param>
    /// <param name="actor">Who made it, by email.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>The team as saved.</returns>
    /// <exception cref="TeamProblemException">The team breaks a rule, or another has its name or group.</exception>
    public async Task<Team> CreateAsync(Team team, string actor, CancellationToken cancellationToken)
    {
        var saved = Clean(team) with { Id = Guid.CreateVersion7(), BuiltIn = false };
        Check(saved);

        if (!await store.InsertAsync(saved, clock.GetUtcNow(), cancellationToken))
        {
            throw new TeamProblemException("Another team has this name or single sign-on group.");
        }

        cache.Forget();
        await WriteAsync(VeyraAudit.TeamCreated, actor, saved.Name, $"{actor} made the team {saved.Name}.", cancellationToken);

        return saved;
    }

    /// <summary>Changes what a team sees or may open; its members stay.</summary>
    /// <param name="id">The team's ID.</param>
    /// <param name="team">The team as it should be.</param>
    /// <param name="actor">Who changed it, by email.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>The team as saved, or <see langword="null"/> when there is no such team.</returns>
    /// <exception cref="TeamProblemException">The team breaks a rule, or another has its name or group.</exception>
    public async Task<Team?> UpdateAsync(Guid id, Team team, string actor, CancellationToken cancellationToken)
    {
        if (await store.FindAsync(id, cancellationToken) is not { } before)
        {
            return null;
        }

        var saved = Clean(team) with { Id = id, BuiltIn = before.BuiltIn };
        Check(saved);

        if (!await store.UpdateAsync(saved, clock.GetUtcNow(), cancellationToken))
        {
            throw new TeamProblemException("Another team has this name or single sign-on group.");
        }

        cache.Forget();
        await WriteAsync(
            VeyraAudit.TeamChanged,
            actor,
            saved.Name,
            $"{actor} changed the team {saved.Name}: {TeamChanges.Describe(before, saved)}.",
            cancellationToken);

        return saved;
    }

    /// <summary>Deletes a team that is not built in.</summary>
    /// <param name="id">The team's ID.</param>
    /// <param name="actor">Who deleted it, by email.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>Whether a team was deleted.</returns>
    /// <exception cref="TeamProblemException">The team is built in.</exception>
    public async Task<bool> DeleteAsync(Guid id, string actor, CancellationToken cancellationToken)
    {
        if (await store.FindAsync(id, cancellationToken) is not { } team)
        {
            return false;
        }

        if (team.BuiltIn)
        {
            throw new TeamProblemException("Everyone (today's access) can be changed or left, not deleted.");
        }

        await store.DeleteAsync(id, cancellationToken);
        cache.Forget();
        await WriteAsync(VeyraAudit.TeamDeleted, actor, team.Name, $"{actor} deleted the team {team.Name}.", cancellationToken);

        return true;
    }

    /// <summary>Puts people in exactly these teams, adding and removing by hand.</summary>
    /// <param name="userId">The person's ID.</param>
    /// <param name="teamIds">The teams they should be in.</param>
    /// <param name="actor">Who changed it, by email.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>Whether the person exists.</returns>
    /// <exception cref="TeamProblemException">A team does not exist.</exception>
    public async Task<bool> SetTeamsAsync(
        Guid userId,
        IReadOnlyCollection<Guid> teamIds,
        string actor,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(teamIds);

        if (await users.FindByIdAsync(userId, cancellationToken) is not { } user)
        {
            return false;
        }

        var all = (await store.ListAsync(cancellationToken)).ToDictionary(team => team.Team.Id);

        if (teamIds.FirstOrDefault(id => !all.ContainsKey(id)) is var missing && missing != Guid.Empty)
        {
            throw new TeamProblemException("One of the teams does not exist.");
        }

        var now = clock.GetUtcNow();
        var records = new List<AuditRecord>();

        foreach (var (id, team) in all)
        {
            var isIn = team.Members.Any(member => member.UserId == userId);
            var shouldBe = teamIds.Contains(id);

            if (shouldBe && (!isIn || team.Members.Single(member => member.UserId == userId).FromGroup))
            {
                await store.AddMemberAsync(id, userId, now, cancellationToken);
                records.Add(Record(VeyraAudit.MemberAdded, actor, $"user {user.Email}", $"{actor} put {user.Email} in {team.Team.Name}."));
            }
            else if (!shouldBe && isIn)
            {
                await store.RemoveMemberAsync(id, userId, cancellationToken);
                records.Add(Record(VeyraAudit.MemberRemoved, actor, $"user {user.Email}", $"{actor} took {user.Email} out of {team.Team.Name}."));
            }
        }

        if (records.Count > 0)
        {
            cache.Forget();
            await audit.WriteAsync(records, cancellationToken);
        }

        return true;
    }

    /// <summary>Follows the single sign-on groups the provider named for a person at their sign-in.</summary>
    /// <param name="user">The person.</param>
    /// <param name="groups">The groups.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>A task that completes when their teams follow the groups.</returns>
    public async Task FollowGroupsAsync(AccessUser user, IReadOnlyCollection<string> groups, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(user);

        var (joined, left) = await store.FollowGroupsAsync(user.Id, groups, clock.GetUtcNow(), cancellationToken);

        if (joined.Count + left.Count == 0)
        {
            return;
        }

        cache.Forget();
        await audit.WriteAsync(
            [
                .. joined.Select(team => Record(
                    VeyraAudit.MemberAdded,
                    "single sign-on",
                    $"user {user.Email}",
                    $"{user.Email} joined {team} through their single sign-on group.")),
                .. left.Select(team => Record(
                    VeyraAudit.MemberRemoved,
                    "single sign-on",
                    $"user {user.Email}",
                    $"{user.Email} left {team}: their single sign-on group no longer names them.")),
            ],
            cancellationToken);
    }

    private static Team Clean(Team team)
    {
        ArgumentNullException.ThrowIfNull(team);

        static IReadOnlyList<string>? Distinct(IReadOnlyList<string>? values) =>
            values is null ? null : [.. values.Select(value => value.Trim()).Distinct(StringComparer.Ordinal)];

        return team with
        {
            Name = team.Name?.Trim() ?? string.Empty,
            Description = string.IsNullOrWhiteSpace(team.Description) ? null : team.Description.Trim(),
            Areas = team.Areas.Where(area => area.Value > AreaLevel.None).ToDictionary(),
            Environments = Distinct(team.Environments),
            Blocks = Distinct(team.Blocks),
            SingleSignOnGroup = string.IsNullOrWhiteSpace(team.SingleSignOnGroup) ? null : team.SingleSignOnGroup.Trim(),
        };
    }

    private static void Check(Team team)
    {
        if (TeamRules.Problem(team) is { } problem)
        {
            throw new TeamProblemException(problem);
        }
    }

    private Task WriteAsync(string action, string actor, string team, string text, CancellationToken cancellationToken) =>
        audit.WriteAsync([Record(action, actor, $"team {team}", text)], cancellationToken);

    private AuditRecord Record(string action, string actor, string target, string text) =>
        new(
            clock.GetUtcNow(),
            VeyraAudit.Service,
            null,
            action,
            actor,
            target,
            "success",
            text,
            null,
            null,
            new Dictionary<string, string> { ["enduser.id"] = actor },
            new Dictionary<string, string> { ["service.name"] = VeyraAudit.Service });
}
