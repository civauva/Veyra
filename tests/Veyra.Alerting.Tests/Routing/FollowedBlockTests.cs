using Veyra.Alerting.Alerts;
using Veyra.Alerting.Routing;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Tests.Routing;

/// <summary>How a followed thing is matched to an alert's block (ADR 0065).</summary>
public class FollowedBlockTests
{
    [Fact]
    public void Of_ContainerAlert_NamesItWithItsHost()
    {
        var alert = ChannelHearingTests.Alert(
            AlertRules.ContainerRestarts,
            AlertSubject.Container("shop-api", "web-01"),
            AlertSeverity.Warning);

        Assert.Equal(
            new FollowedBlock(AlertBlockKind.Container, "production", "web-01/shop-api"),
            FollowedBlock.Of(alert));
    }

    [Fact]
    public void IsFollowed_ContainerFollowedByItsNameAlone_CountsOnAnyHost()
    {
        var alert = ChannelHearingTests.Alert(
            AlertRules.ContainerRestarts,
            AlertSubject.Container("shop-api", "web-02"),
            AlertSeverity.Warning);
        var follows = new HashSet<FollowedBlock> { new(AlertBlockKind.Container, "production", "shop-api") };

        Assert.True(FollowedBlock.IsFollowed(follows, alert));
    }

    [Fact]
    public void IsFollowed_AnotherService_IsNot()
    {
        var follows = new HashSet<FollowedBlock> { new(AlertBlockKind.Service, "production", "payments") };

        Assert.False(FollowedBlock.IsFollowed(follows, ChannelHearingTests.Service("orders")));
        Assert.True(FollowedBlock.IsFollowed(follows, ChannelHearingTests.Service("payments")));
    }

    [Fact]
    public void Of_HostWithoutEnvironment_HasAnEmptyEnvironment()
    {
        var disk = ChannelHearingTests.Alert(
            AlertRules.DiskSpace,
            AlertSubject.Host("web-01", "/"),
            AlertSeverity.Warning);
        var alert = disk with { Environment = null };

        Assert.Equal(new FollowedBlock(AlertBlockKind.Host, string.Empty, "web-01"), FollowedBlock.Of(alert));
    }
}
