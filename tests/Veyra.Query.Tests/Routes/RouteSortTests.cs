using Veyra.Query.Routes;

namespace Veyra.Query.Tests.Routes;

public class RouteSortTests
{
    [Theory]
    [InlineData(null, "-p95")]
    [InlineData("", "-p95")]
    [InlineData("p50", "p50")]
    [InlineData("-share", "-share")]
    public void TryParse_KnownColumn_KeepsItsName(string? text, string name)
    {
        Assert.True(RouteSort.TryParse(text, out var sort));
        Assert.Equal(name, sort!.Name);
    }

    [Theory]
    [InlineData("slowest")]
    [InlineData("--p95")]
    [InlineData("P95")]
    public void TryParse_OtherText_IsRefused(string text)
    {
        Assert.False(RouteSort.TryParse(text, out var sort));
        Assert.Null(sort);
    }
}
