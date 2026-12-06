using Veyra.Query.Waits;

namespace Veyra.Query.Tests.Waits;

public class WaitSortTests
{
    [Theory]
    [InlineData(null, "-waited")]
    [InlineData("", "-waited")]
    [InlineData("runs", "runs")]
    [InlineData("-average", "-average")]
    [InlineData("plans", "plans")]
    public void TryParse_KnownColumn_IsThatOrder(string? text, string name)
    {
        Assert.True(WaitSort.TryParse(text, out var sort));
        Assert.Equal(name, sort!.Name);
    }

    [Theory]
    [InlineData("text")]
    [InlineData("--waited")]
    [InlineData("Waited")]
    public void TryParse_UnknownColumn_IsRefused(string text)
    {
        Assert.False(WaitSort.TryParse(text, out var sort));
        Assert.Null(sort);
    }
}
