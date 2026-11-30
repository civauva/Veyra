using Veyra.Access.Teams;
using Veyra.Core.Alerts;
using Veyra.Core.Security;

namespace Veyra.Access.Tests.Teams;

/// <summary>A person's access from their role and teams (ADR 0047), without a database.</summary>
public sealed class AccessGrantsTests
{
    [Fact]
    public void Combine_Admin_HasEverythingWhateverTheirTeams()
    {
        var access = AccessGrants.Combine(VeyraRole.Admin, false, [Team("Support", (AccessArea.Logs, AreaLevel.View))]);

        Assert.True(access.IsAdmin);
        Assert.Equal(AreaLevel.Edit, access.Level(AccessArea.Users));
        Assert.Null(access.Environments);
        Assert.True(access.ShowSqlText);
    }

    [Fact]
    public void Combine_NoTeam_SeesNothing()
    {
        var access = AccessGrants.Combine(VeyraRole.Editor, false, []);

        Assert.All(AccessAreas.All, area => Assert.Equal(AreaLevel.None, access.Level(area)));
        Assert.Empty(access.Environments!);
        Assert.False(access.Sees("production"));
    }

    [Fact]
    public void Combine_TwoTeams_GetTheMostEitherAllows()
    {
        var payments = Team("Payments", (AccessArea.Logs, AreaLevel.View), (AccessArea.Alerts, AreaLevel.Edit)) with
        {
            Environments = ["production"],
            ShowLogBodies = true,
        };
        var dba = Team("DBA", (AccessArea.Logs, AreaLevel.View), (AccessArea.Databases, AreaLevel.Edit)) with
        {
            Environments = ["production", "staging"],
            ShowSqlText = true,
        };

        var access = AccessGrants.Combine(VeyraRole.Editor, false, [payments, dba]);

        Assert.Equal(
            (AreaLevel.View, AreaLevel.Edit, AreaLevel.Edit, AreaLevel.None),
            (access.Level(AccessArea.Logs),
                access.Level(AccessArea.Alerts),
                access.Level(AccessArea.Databases),
                access.Level(AccessArea.Settings)));
        Assert.Equal(["production", "staging"], access.Environments!.Order());
        Assert.Equal((true, true, false), (access.ShowSqlText, access.ShowLogBodies, access.ShowRequestDetails));
        Assert.Equal(["Payments", "DBA"], access.Teams);
    }

    [Fact]
    public void Combine_Viewer_NeverGetsMoreThanView()
    {
        var access = AccessGrants.Combine(VeyraRole.Viewer, false, [Team("Ops", (AccessArea.Alerts, AreaLevel.Edit))]);

        Assert.Equal(AreaLevel.View, access.Level(AccessArea.Alerts));
    }

    [Fact]
    public void Combine_OneTeamWithEveryEnvironment_SeesEveryEnvironmentAndBlock()
    {
        var narrow = Team("Payments") with { Environments = ["production"], Blocks = ["system:payments"] };
        var wide = Team("Everyone") with { Environments = null, Blocks = null };

        var access = AccessGrants.Combine(VeyraRole.Viewer, false, [narrow, wide]);

        Assert.Equal((null, null), (access.Environments, access.Blocks));
        Assert.True(access.Sees(null));
    }

    [Fact]
    public void Combine_AllOfOneEnvironmentAndOneSystemOfAnother_SeesEachTeamsOwnGrantOnly()
    {
        var production = Team("Production") with { Environments = ["production"], Blocks = null };
        var shop = Team("Shop staging") with { Environments = ["staging"], Blocks = ["system:shop"] };
        var systems = new Dictionary<string, IReadOnlySet<string>>
        {
            ["shop"] = new HashSet<string> { "service:staging:checkout", "service:production:checkout" },
        };

        var access = AccessGrants.Combine(VeyraRole.Viewer, false, [production, shop]);
        var scope = access.WithSystems(systems).Scope;

        Assert.True(access.NamesSystems);

        Assert.True(scope.SeesBlock(AlertBlockKind.Service, "production", "billing"));
        Assert.True(scope.SeesBlock(AlertBlockKind.Host, "production", "web-02"));
        Assert.True(scope.SeesBlock(AlertBlockKind.Service, "staging", "checkout"));
        Assert.False(scope.SeesBlock(AlertBlockKind.Service, "staging", "billing"));
        Assert.False(scope.SeesBlock(AlertBlockKind.Host, "staging", "web-02"));
        Assert.False(scope.SeesBlock(AlertBlockKind.Service, "qa", "checkout"));
    }

    [Fact]
    public void Combine_EveryoneAndANarrowTeam_SeesEverything()
    {
        var everyone = Team("Everyone") with { Environments = null, Blocks = null };
        var narrow = Team("Shop staging") with { Environments = ["staging"], Blocks = ["system:shop"] };

        var scope = AccessGrants.Combine(VeyraRole.Viewer, false, [narrow, everyone]).Scope;

        Assert.Same(ReadScope.Everything, scope);
    }

    [Fact]
    public void Combine_TeamsWithEveryBlockInSomeEnvironments_LimitsOnlyTheEnvironments()
    {
        var production = Team("Production") with { Environments = ["production"], Blocks = null };
        var staging = Team("Staging") with { Environments = ["staging"], Blocks = null };

        var scope = AccessGrants.Combine(VeyraRole.Viewer, false, [production, staging]).Scope;

        Assert.Null(scope.Blocks);
        Assert.Equal(["production", "staging"], scope.Visible);
    }

    [Fact]
    public void Combine_SimpleOnly_OnlyWhenEveryTeamIs()
    {
        var support = Team("Support") with { SimpleOnly = true };
        var developers = Team("Developers") with { SimpleOnly = false };

        Assert.True(AccessGrants.Combine(VeyraRole.Viewer, false, [support]).SimpleOnly);
        Assert.False(AccessGrants.Combine(VeyraRole.Viewer, false, [support, developers]).SimpleOnly);
    }

    [Fact]
    public void Combine_Auditor_OpensTheAuditTrailWithoutATeamGivingIt()
    {
        var access = AccessGrants.Combine(VeyraRole.Viewer, true, [Team("Support", (AccessArea.Logs, AreaLevel.View))]);

        Assert.Equal(AreaLevel.View, access.Level(AccessArea.AuditTrail));
    }

    private static Team Team(string name, params (AccessArea Area, AreaLevel Level)[] areas) =>
        new(
            Guid.NewGuid(),
            name,
            null,
            false,
            areas.ToDictionary(area => area.Area, area => area.Level),
            false,
            false,
            false,
            false,
            ["production"],
            null,
            null);
}
