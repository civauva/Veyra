using Veyra.Core.Security;
using Veyra.Mcp.Tools;

namespace Veyra.Mcp.Tests.Tools;

/// <summary>What an agent passes a tool is checked and escaped before it becomes part of a route (ADR 0084).</summary>
public sealed class ToolArgumentsTests
{
    private static readonly DateTimeOffset _now = new(2026, 12, 15, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Route_SegmentThatTriesToLeaveItsPath_IsEscapedAndRefusedByTheRouteList()
    {
        var route = ToolArguments.Route("/api/v1/metrics/hosts/{0}", ["../../users"]);

        Assert.Equal("/api/v1/metrics/hosts/..%2F..%2Fusers", route);
        Assert.True(AgentRoutes.Allows(route.Split('?')[0]));
        Assert.DoesNotContain("/users", route.Replace("%2F", "?", StringComparison.Ordinal));
    }

    [Fact]
    public void Route_QueryValues_AreEscapedAndEmptyOnesLeftOut()
    {
        var route = ToolArguments.Route("/api/v1/logs", [], ("q", "a&b=c"), ("host", null), ("limit", "5"));

        Assert.Equal("/api/v1/logs?q=a%26b%3Dc&limit=5", route);
    }

    [Theory]
    [InlineData(null, "1h")]
    [InlineData("24h", "24h")]
    public void Window_KnownRange_GivesTheRangeAndItsTimes(string? range, string expected)
    {
        var window = ToolArguments.Window(range, _now);

        Assert.Equal(("range", expected), window[0]);
        Assert.Equal(_now.ToString("O"), window[2].Value);
    }

    [Theory]
    [InlineData("1y")]
    [InlineData("30d")]
    public void Window_UnknownRange_SaysWhatItTakes(string range)
    {
        var exception = Assert.Throws<ToolArgumentException>(() => ToolArguments.Window(range, _now));

        Assert.Contains("15m, 1h, 6h, 24h, 7d", exception.Message);
    }

    [Fact]
    public void Text_EmptyOrTooLong_IsRefused()
    {
        Assert.Throws<ToolArgumentException>(() => ToolArguments.Text("query", "  "));
        Assert.Throws<ToolArgumentException>(() => ToolArguments.Text("query", new string('a', 501)));
        Assert.Equal("ok", ToolArguments.Text("query", " ok "));
    }

    [Fact]
    public void OneOf_OtherValue_IsRefused()
    {
        Assert.Throws<ToolArgumentException>(() => ToolArguments.OneOf("engine", "mysql", ToolArguments.Engines));
        Assert.Equal("postgresql", ToolArguments.OneOf("engine", "postgresql", ToolArguments.Engines));
    }

    [Theory]
    [InlineData(null, 50)]
    [InlineData(0, 1)]
    [InlineData(5000, 50)]
    public void Limit_KeepsWithinTheToolsMost(int? asked, int expected) =>
        Assert.Equal(expected, ToolArguments.Limit(asked, 50));
}
