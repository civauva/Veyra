using Veyra.Access.Teams;
using Veyra.Core.Security;

namespace Veyra.Access.Api;

/// <summary>Turns teams and access into their API answers, and requests into teams (ADR 0047).</summary>
internal static class TeamResponses
{
    /// <summary>A team with its members.</summary>
    /// <param name="team">The team and its members.</param>
    /// <returns>The answer.</returns>
    public static TeamResponse Team(TeamWithMembers team) => new(
        team.Team.Id,
        team.Team.Name,
        team.Team.Description,
        team.Team.BuiltIn,
        Areas(team.Team.Areas),
        team.Team.SimpleOnly,
        team.Team.ShowSqlText,
        team.Team.ShowLogBodies,
        team.Team.ShowRequestDetails,
        team.Team.Environments,
        team.Team.Blocks,
        team.Team.SingleSignOnGroup,
        [.. team.Members.Select(member => new TeamMemberResponse(member.UserId, member.FromGroup))]);

    /// <summary>A person's access, as the app needs it.</summary>
    /// <param name="access">The access.</param>
    /// <returns>The answer.</returns>
    public static AccessSummaryResponse Access(CallerAccess access) => new(
        access.IsAdmin,
        Areas(AccessAreas.All.ToDictionary(area => area, access.Level)),
        access.SimpleOnly,
        access.ShowSqlText,
        access.ShowLogBodies,
        access.ShowRequestDetails,
        access.Environments?.Order(StringComparer.Ordinal).ToList(),
        access.Blocks?.Order(StringComparer.Ordinal).ToList(),
        access.Teams);

    /// <summary>A person's access, and which of their teams gives each part.</summary>
    /// <param name="access">Their access.</param>
    /// <param name="teams">Their teams.</param>
    /// <returns>The answer.</returns>
    public static UserAccessResponse UserAccess(CallerAccess access, IReadOnlyList<Team> teams)
    {
        var areaFrom = new Dictionary<string, IReadOnlyList<string>>();

        foreach (var area in AccessAreas.All)
        {
            var level = access.Level(area);

            if (level > AreaLevel.None)
            {
                areaFrom[AccessAreas.Name(area)] =
                    [.. teams.Where(team => team.Areas.GetValueOrDefault(area) >= level).Select(team => team.Name)];
            }
        }

        var sensitiveFrom = new Dictionary<string, IReadOnlyList<string>>
        {
            ["sql-text"] = [.. teams.Where(team => team.ShowSqlText).Select(team => team.Name)],
            ["log-bodies"] = [.. teams.Where(team => team.ShowLogBodies).Select(team => team.Name)],
            ["request-details"] = [.. teams.Where(team => team.ShowRequestDetails).Select(team => team.Name)],
        };

        var scopeFrom = new Dictionary<string, IReadOnlyList<string>>();

        foreach (var team in teams)
        {
            foreach (var part in (team.Environments ?? []).Concat(team.Blocks ?? []))
            {
                scopeFrom[part] = [.. (scopeFrom.GetValueOrDefault(part) ?? []).Append(team.Name)];
            }
        }

        return new UserAccessResponse(
            Access(access),
            [.. teams.Select(team => new TeamReferenceResponse(team.Id, team.Name))],
            areaFrom,
            sensitiveFrom,
            scopeFrom);
    }

    /// <summary>Reads a request into a team, or says what is wrong with its areas.</summary>
    /// <param name="request">The request.</param>
    /// <param name="team">The team, when the areas are right.</param>
    /// <returns>The problem in words, or <see langword="null"/>.</returns>
    public static string? Read(TeamRequest request, out Team team)
    {
        ArgumentNullException.ThrowIfNull(request);

        var areas = new Dictionary<AccessArea, AreaLevel>();

        foreach (var (name, level) in request.Areas ?? new Dictionary<string, string>())
        {
            if (!AccessAreas.TryParse(name, out var area) || !AccessAreas.TryParseLevel(level, out var parsed))
            {
                team = null!;

                return $"{name}: {level} is not an area and a level (none, view, or edit).";
            }

            areas[area] = parsed;
        }

        team = new Team(
            Guid.Empty,
            request.Name,
            request.Description,
            false,
            areas,
            request.SimpleOnly,
            request.ShowSqlText,
            request.ShowLogBodies,
            request.ShowRequestDetails,
            request.Environments,
            request.Blocks,
            request.SingleSignOnGroup);

        return null;
    }

    private static Dictionary<string, string> Areas(IReadOnlyDictionary<AccessArea, AreaLevel> areas) =>
        areas
            .Where(area => area.Value > AreaLevel.None)
            .OrderBy(area => area.Key)
            .ToDictionary(area => AccessAreas.Name(area.Key), area => AccessAreas.Name(area.Value));
}
