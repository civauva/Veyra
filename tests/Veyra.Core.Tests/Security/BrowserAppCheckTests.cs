using Veyra.Core.Security;

namespace Veyra.Core.Tests.Security;

/// <summary>Which sites a front end's requests may come from (ADR 0038), local development included (ADR 0087).</summary>
public class BrowserAppCheckTests
{
    [Theory]
    [InlineData("https://localhost:7074")]
    [InlineData("http://localhost:5173")]
    [InlineData("http://127.0.0.1:8080/")]
    [InlineData("https://[::1]:3000")]
    [InlineData("http://LOCALHOST")]
    public void IsLocal_ThisMachineOnAnyPort_IsTrue(string origin)
    {
        Assert.True(BrowserAppCheck.IsLocal(origin));
    }

    [Theory]
    [InlineData("https://localhost.example.com")]
    [InlineData("https://app.example.com")]
    [InlineData("https://localhost:7074/login")]
    [InlineData("ftp://localhost")]
    [InlineData("http://127.0.0.2")]
    [InlineData("")]
    [InlineData(null)]
    public void IsLocal_AnyOtherOrigin_IsFalse(string? origin)
    {
        Assert.False(BrowserAppCheck.IsLocal(origin));
    }

    [Fact]
    public void Allows_LocalOrigin_OnlyWhenLocalDevelopmentIsAllowed()
    {
        var closed = App(allowLocalDevelopment: false);
        var open = App(allowLocalDevelopment: true);

        Assert.False(closed.Allows("https://localhost:7074"));
        Assert.True(open.Allows("https://localhost:7074"));
        Assert.True(open.Allows("https://app.example.com"));
        Assert.False(open.Allows("https://other.example.com"));
    }

    private static BrowserAppCheck App(bool allowLocalDevelopment) => new(
        Guid.NewGuid(),
        "shop-web",
        "production",
        ["https://app.example.com"],
        600,
        20_000,
        AllowLocalDevelopment: allowLocalDevelopment);
}
