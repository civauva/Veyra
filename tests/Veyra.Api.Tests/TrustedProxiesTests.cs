using System.Net;

namespace Veyra.Api.Tests;

/// <summary>Whose X-Forwarded-* headers Veyra believes: its reverse proxy's, never a stranger's.</summary>
public class TrustedProxiesTests
{
    [Theory]
    [InlineData("127.0.0.1")]
    [InlineData("::1")]
    [InlineData("10.4.0.2")]
    [InlineData("172.19.0.1")]
    [InlineData("192.168.1.20")]
    [InlineData("fd12:3456::1")]
    public void Networks_Default_TrustsLoopbackAndPrivateNetworks(string address)
    {
        var options = Configured(null);

        Assert.True(Trusts(options, address));
    }

    [Theory]
    [InlineData("203.0.113.9")]
    [InlineData("8.8.8.8")]
    [InlineData("2001:db8::1")]
    [InlineData("172.32.0.1")]
    public void Networks_Default_DoesNotTrustPublicAddresses(string address)
    {
        Assert.False(Trusts(Configured(""), address));
    }

    [Fact]
    public void Networks_OwnNetworks_ReplaceTheDefault()
    {
        var options = Configured(" 203.0.113.0/24 , 2001:db8::/32 ");

        Assert.Equal(
            (true, true, false),
            (Trusts(options, "203.0.113.9"), Trusts(options, "2001:db8::1"), Trusts(options, "10.4.0.2")));
    }

    [Fact]
    public void Networks_SingleAddress_IsTrustedAlone()
    {
        var options = Configured("198.51.100.7");

        Assert.Equal((true, false), (Trusts(options, "198.51.100.7"), Trusts(options, "198.51.100.8")));
    }

    [Fact]
    public void Networks_NotANetwork_SaysWhichSettingIsWrong()
    {
        var error = Assert.Throws<InvalidOperationException>(() => Configured("10.0.0.0/8, proxy.local"));

        Assert.Contains("VEYRA_TRUSTED_PROXIES", error.Message, StringComparison.Ordinal);
        Assert.Contains("proxy.local", error.Message, StringComparison.Ordinal);
    }

    private static IReadOnlyList<IPNetwork> Configured(string? networks) => TrustedProxies.Networks(networks);

    private static bool Trusts(IReadOnlyList<IPNetwork> networks, string address) =>
        networks.Any(network => network.Contains(IPAddress.Parse(address)));
}
