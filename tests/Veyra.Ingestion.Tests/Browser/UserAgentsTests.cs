using Veyra.Ingestion.Browser;

namespace Veyra.Ingestion.Tests.Browser;

/// <summary>
/// User agents shortened to the browser and its major version (ADR 0038), so they no longer tell devices apart.
/// </summary>
public class UserAgentsTests
{
    [Theory]
    [InlineData(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Chrome 131")]
    [InlineData(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.70",
        "Edge 131")]
    [InlineData("Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0", "Firefox 133")]
    [InlineData(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
        "Safari 18")]
    [InlineData(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 OPR/115.0.0.0",
        "Opera 115")]
    [InlineData("curl/8.5.0", "Other")]
    [InlineData("", "Other")]
    public void Shorten_UserAgent_LeavesTheBrowserAndItsMajorVersion(string userAgent, string shortened)
    {
        Assert.Equal(shortened, UserAgents.Shorten(userAgent));
    }
}
