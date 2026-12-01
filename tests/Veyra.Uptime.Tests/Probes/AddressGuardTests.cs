using System.Net;
using Veyra.Uptime.Probes;

namespace Veyra.Uptime.Tests.Probes;

public sealed class AddressGuardTests
{
    [Theory]
    [InlineData("169.254.169.254")]
    [InlineData("169.254.0.1")]
    [InlineData("fe80::1")]
    [InlineData("::ffff:169.254.169.254")]
    [InlineData("0.0.0.0")]
    public void IsRefused_LinkLocalOrUnspecified_IsRefused(string address)
    {
        Assert.True(AddressGuard.IsRefused(IPAddress.Parse(address)));
    }

    [Theory]
    [InlineData("127.0.0.1")]
    [InlineData("10.0.0.5")]
    [InlineData("192.168.1.10")]
    [InlineData("93.184.216.34")]
    [InlineData("2001:db8::1")]
    public void IsRefused_OrdinaryAddress_IsAllowed(string address)
    {
        Assert.False(AddressGuard.IsRefused(IPAddress.Parse(address)));
    }
}
