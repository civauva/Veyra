using Veyra.Agents.Agents;

namespace Veyra.Agents.Tests.Agents;

/// <summary>An agent's version against the one Veyra pins (VEY-127).</summary>
public class AgentVersionsTests
{
    [Theory]
    [InlineData("0.140.0", "0.140.0", AgentVersionState.Current)]
    [InlineData("0.139.0", "0.140.0", AgentVersionState.Outdated)]
    [InlineData("0.99.1", "0.140.0", AgentVersionState.Outdated)]
    [InlineData("0.142.0", "0.140.0", AgentVersionState.Newer)]
    [InlineData("1.0.0", "0.140.0", AgentVersionState.Newer)]
    public void Of_ReportedVersion_ComparesItNumberByNumber(
        string reported,
        string expected,
        AgentVersionState state)
    {
        Assert.Equal(state, AgentVersions.Of(reported, expected));
    }

    [Theory]
    [InlineData("0.140.1", "0.140.0")]
    [InlineData("0.140.0", "0.140.1")]
    public void Of_PatchOfTheSameRelease_IsCurrent(string reported, string expected)
    {
        // OpenTelemetry's 0.140.0 release ships a Collector that reports 0.140.1: a release's patches are one version.
        Assert.Equal(AgentVersionState.Current, AgentVersions.Of(reported, expected));
    }

    [Theory]
    [InlineData("v0.140.0")]
    [InlineData("0.140.0-dev")]
    [InlineData("0.140.0+build.7")]
    public void Of_PrefixOrSuffix_IsReadAsTheVersionItNames(string reported)
    {
        Assert.Equal(AgentVersionState.Current, AgentVersions.Of(reported, "0.140.0"));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("latest")]
    public void Of_NoVersionOrNoneItCanRead_IsUnknown(string? reported)
    {
        Assert.Null(AgentVersions.Of(reported, "0.140.0"));
    }

    [Theory]
    [InlineData("0.138.0", "0.140.0", 2)]
    [InlineData("0.140.1", "0.140.0", 0)]
    [InlineData("0.142.0", "0.140.0", -2)]
    [InlineData("1.0.0", "0.140.0", -1)]
    [InlineData("latest", "0.140.0", null)]
    [InlineData(null, "0.140.0", null)]
    public void ReleasesBehind_ReportedVersion_CountsTheReleasesToTheExpectedOne(
        string? reported,
        string expected,
        int? behind)
    {
        Assert.Equal(behind, AgentVersions.ReleasesBehind(reported, expected));
    }
}
