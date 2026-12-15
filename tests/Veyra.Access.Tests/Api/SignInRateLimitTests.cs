using System.Net;
using Veyra.Access.Api;

namespace Veyra.Access.Tests.Api;

/// <summary>Which attempts share the sign-in rate limit: one address, or one IPv6 network of a household.</summary>
public class SignInRateLimitTests
{
    [Fact]
    public void Partition_AddressesOfOneIpv6Network_ShareOneLimit()
    {
        Assert.Equal(
            SignInRateLimit.Partition(IPAddress.Parse("2001:db8:7:1::1")),
            SignInRateLimit.Partition(IPAddress.Parse("2001:db8:7:1:ffff:ffff:ffff:fffe")));
    }

    [Fact]
    public void Partition_TwoIpv6Networks_HaveTheirOwnLimits()
    {
        Assert.NotEqual(
            SignInRateLimit.Partition(IPAddress.Parse("2001:db8:7:1::1")),
            SignInRateLimit.Partition(IPAddress.Parse("2001:db8:7:2::1")));
    }

    [Fact]
    public void Partition_Ipv4_IsTheWholeAddress_AlsoWhenMapped()
    {
        Assert.Equal("203.0.113.9", SignInRateLimit.Partition(IPAddress.Parse("203.0.113.9")));
        Assert.Equal("203.0.113.9", SignInRateLimit.Partition(IPAddress.Parse("::ffff:203.0.113.9")));
        Assert.NotEqual(
            SignInRateLimit.Partition(IPAddress.Parse("203.0.113.9")),
            SignInRateLimit.Partition(IPAddress.Parse("203.0.113.10")));
    }

    [Fact]
    public void Partition_NoAddress_IsOneSharedLimit()
    {
        Assert.Equal("unknown", SignInRateLimit.Partition(null));
    }
}
