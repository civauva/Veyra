using Veyra.Access.Api;

namespace Veyra.Access.Tests.Api;

/// <summary>Where a sign-in may send the browser afterwards: only a path inside Veyra.</summary>
public class ReturnPathsTests
{
    [Theory]
    [InlineData("/logs")]
    [InlineData("/services/checkout?range=1h")]
    [InlineData("/traces#span-7")]
    public void Local_PathInsideVeyra_IsKept(string path)
    {
        Assert.Equal(path, ReturnPaths.Local(path));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("logs")]
    [InlineData("//evil.example")]
    [InlineData("/\\evil.example")]
    [InlineData("/\t/evil.example")]
    [InlineData("/\n/evil.example")]
    [InlineData("/\r\n/evil.example")]
    [InlineData("/logs\\..\\\\evil.example")]
    [InlineData("/\u007f/evil.example")]
    [InlineData("https://evil.example")]
    public void Local_AnythingElse_IsTheHomePage(string? path)
    {
        // Browsers drop tabs and line breaks from addresses and read a backslash as a slash, so these lead elsewhere.
        Assert.Equal("/", ReturnPaths.Local(path));
    }
}
