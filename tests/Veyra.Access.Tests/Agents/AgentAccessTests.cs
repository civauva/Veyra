using Veyra.Access.Agents;
using Veyra.Access.Teams;
using Veyra.Core.Security;

namespace Veyra.Access.Tests.Agents;

/// <summary>
/// An agent key's access: its team's areas and scope, never more than View, never the areas an agent must not read,
/// and the sensitive kinds its own switches allow (ADR 0084).
/// </summary>
public sealed class AgentAccessTests
{
    [Fact]
    public void For_TeamThatEditsEverything_GivesViewAndNeverTheAdminAreas()
    {
        var team = Team(AccessAreas.All.Select(area => (area, AreaLevel.Edit)).ToArray());

        var access = AgentAccess.For(team, Key());

        Assert.False(access.IsAdmin);
        Assert.Equal(AreaLevel.View, access.Level(AccessArea.Logs));
        Assert.Equal(AreaLevel.View, access.Level(AccessArea.Alerts));
        Assert.Equal(AreaLevel.View, access.Level(AccessArea.Databases));
        Assert.All(
            new[] { AccessArea.Settings, AccessArea.Users, AccessArea.AuditTrail, AccessArea.Integrations, AccessArea.DataFlow },
            area => Assert.Equal(AreaLevel.None, access.Level(area)));
        Assert.False(access.SimpleOnly);
    }

    [Fact]
    public void For_Scope_IsTheTeams()
    {
        var team = Team((AccessArea.Logs, AreaLevel.View)) with { Environments = ["production"], Blocks = ["service:checkout"] };

        var access = AgentAccess.For(team, Key());

        Assert.Equal(["production"], access.Environments!);
        Assert.False(access.Sees("staging"));
    }

    [Fact]
    public void For_SensitiveKinds_FollowTheKeyNotTheTeam()
    {
        var team = Team((AccessArea.Logs, AreaLevel.View)) with
        {
            ShowSqlText = true,
            ShowLogBodies = true,
            ShowRequestDetails = true,
        };

        var hidden = AgentAccess.For(team, Key());
        var bodies = AgentAccess.For(team, Key() with { ShowLogBodies = true });

        Assert.Equal((false, false, false), (hidden.ShowSqlText, hidden.ShowLogBodies, hidden.ShowRequestDetails));
        Assert.Equal((false, true, false), (bodies.ShowSqlText, bodies.ShowLogBodies, bodies.ShowRequestDetails));
    }

    [Fact]
    public void For_SimpleOnlyTeam_StillReadsAdvancedParts()
    {
        // Simple is how much a screen shows, not a boundary (ADR 0047); an agent reads what its areas allow.
        var access = AgentAccess.For(Team((AccessArea.Logs, AreaLevel.View)) with { SimpleOnly = true }, Key());

        Assert.False(access.SimpleOnly);
    }

    private static Team Team(params (AccessArea Area, AreaLevel Level)[] areas) => new(
        Guid.NewGuid(),
        "On call",
        null,
        false,
        areas.ToDictionary(pair => pair.Area, pair => pair.Level),
        false,
        false,
        false,
        false,
        null,
        null,
        null);

    private static AgentKey Key() => new(
        Guid.NewGuid(),
        "Claude Code · ops",
        Guid.NewGuid(),
        false,
        false,
        false,
        false,
        [],
        DateTimeOffset.UnixEpoch.AddDays(30),
        "vya_AbCdEfGh",
        DateTimeOffset.UnixEpoch,
        Guid.NewGuid(),
        null,
        null);
}
