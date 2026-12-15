using System.Net;
using Veyra.Access.Agents;

namespace Veyra.Access.Tests.Agents;

/// <summary>What an Admin may give an agent key, and where a key may come from (ADR 0084).</summary>
public sealed class AgentKeyRulesTests
{
    private static readonly Guid _team = Guid.Parse("0195a000-0000-7000-8000-000000000251");

    [Fact]
    public void Problem_SoundKey_IsNone()
    {
        Assert.Null(AgentKeyRules.Problem(Input()));
    }

    [Theory]
    [InlineData("", 30, "Give the key a name.")]
    [InlineData("ops", 0, "A key lasts from 1 to 90 days.")]
    [InlineData("ops", 91, "A key lasts from 1 to 90 days.")]
    public void Problem_NameOrDays_SaysWhatToFix(string name, int days, string problem)
    {
        Assert.Equal(problem, AgentKeyRules.Problem(Input() with { Name = name, ExpiresInDays = days }));
    }

    [Fact]
    public void Problem_AddressThatIsNoNetwork_NamesIt()
    {
        var problem = AgentKeyRules.Problem(Input() with { AllowedNetworks = ["10.20.0.0/16", "not-an-address"] });

        Assert.Equal("\"not-an-address\" is not an address or a network such as 10.0.0.0/8.", problem);
    }

    [Fact]
    public void Problem_NoTeam_AsksForOne()
    {
        Assert.Equal("Choose the team whose access the agent gets.", AgentKeyRules.Problem(Input() with { TeamId = Guid.Empty }));
    }

    [Theory]
    [InlineData("10.20.3.4", true)]
    [InlineData("192.168.1.9", true)]
    [InlineData("10.21.0.1", false)]
    [InlineData(null, false)]
    public void Allows_ListedNetworks_LetOnlyTheirAddressesIn(string? remote, bool allowed)
    {
        var address = remote is null ? null : IPAddress.Parse(remote);

        Assert.Equal(allowed, AgentKeyRules.Allows(["10.20.0.0/16", "192.168.1.9"], address));
    }

    [Fact]
    public void Allows_NoNetworks_LetsAnyAddressIn()
    {
        Assert.True(AgentKeyRules.Allows([], IPAddress.Parse("203.0.113.7")));
    }

    [Fact]
    public void Allows_MappedIpv4Address_IsReadAsIpv4()
    {
        Assert.True(AgentKeyRules.Allows(["10.20.0.0/16"], IPAddress.Parse("::ffff:10.20.3.4")));
    }

    private static AgentKeyInput Input() => new("Claude Code · ops", _team, false, false, false, false, 30, []);
}
