using Veyra.Core.Uptime;

namespace Veyra.Core.Tests.Uptime;

public sealed class CheckWatchesTests
{
    [Theory]
    [InlineData("service:shop-api", "service", "shop-api")]
    [InlineData(" Host : web-01 ", "host", "web-01")]
    [InlineData("service:orders:v2", "service", "orders:v2")]
    public void TryParse_KindColonName_IsRead(string value, string kind, string name)
    {
        Assert.True(CheckWatches.TryParse(value, out var watches));
        Assert.Equal(new CheckWatches(kind, name), watches);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("shop-api")]
    [InlineData(":shop-api")]
    [InlineData("service:")]
    [InlineData("database:orders")]
    public void TryParse_NotAServiceOrHostWithAName_IsRefused(string? value)
    {
        Assert.False(CheckWatches.TryParse(value, out _));
    }
}
