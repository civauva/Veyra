using Veyra.Access.Teams;
using Veyra.Core.Security;

namespace Veyra.Access.Tests.Teams;

/// <summary>What a team must hold before it is saved (ADR 0047).</summary>
public sealed class TeamRulesTests
{
    private static readonly Team _valid = new(
        Guid.NewGuid(),
        "Payments",
        "Payments and billing on-call",
        false,
        new Dictionary<AccessArea, AreaLevel> { [AccessArea.Logs] = AreaLevel.View },
        false,
        false,
        true,
        false,
        ["production"],
        ["system:sys-1", "database:production:microsoft.sql_server orders-db"],
        "sg-veyra-payments");

    [Fact]
    public void Problem_ValidTeam_IsNone()
    {
        Assert.Null(TeamRules.Problem(_valid));
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public void Problem_NoName_IsSaid(string name)
    {
        Assert.Contains("name", TeamRules.Problem(_valid with { Name = name }), StringComparison.Ordinal);
    }

    [Fact]
    public void Problem_BlockThatIsNoBlock_IsSaid()
    {
        Assert.NotNull(TeamRules.Problem(_valid with { Blocks = ["orders-db"] }));
        Assert.NotNull(TeamRules.Problem(_valid with { Blocks = ["system:"] }));
    }

    [Fact]
    public void Problem_EmptyEnvironment_IsSaid()
    {
        Assert.NotNull(TeamRules.Problem(_valid with { Environments = [""] }));
    }

    [Theory]
    [InlineData(AccessArea.Topology)]
    [InlineData(AccessArea.DataFlow)]
    [InlineData(AccessArea.Settings)]
    [InlineData(AccessArea.Users)]
    [InlineData(AccessArea.Integrations)]
    [InlineData(AccessArea.AuditTrail)]
    public void Problem_EditInAnAreaOnlyAdminsChange_IsSaid(AccessArea area)
    {
        var team = _valid with { Areas = new Dictionary<AccessArea, AreaLevel> { [area] = AreaLevel.Edit } };

        Assert.Contains("Admins", TeamRules.Problem(team), StringComparison.Ordinal);
        Assert.Null(TeamRules.Problem(team with { Areas = new Dictionary<AccessArea, AreaLevel> { [area] = AreaLevel.View } }));
    }

    [Fact]
    public void Problem_EditOnTopologyMaps_IsNone()
    {
        // Topology maps are designed by teams (ADR 0078); only the observed dependency map stays view-only.
        var team = _valid with { Areas = new Dictionary<AccessArea, AreaLevel> { [AccessArea.TopologyMaps] = AreaLevel.Edit } };

        Assert.Null(TeamRules.Problem(team));
    }

    [Fact]
    public void Problem_EverythingOpen_IsNone()
    {
        Assert.Null(TeamRules.Problem(_valid with { Environments = null, Blocks = null, SingleSignOnGroup = null }));
    }
}
