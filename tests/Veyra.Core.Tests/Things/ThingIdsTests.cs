using Veyra.Core.Things;

namespace Veyra.Core.Tests.Things;

/// <summary>A thing's ID, <c>kind:environment:name</c>, as pins and the menu's states name it (ADR 0058).</summary>
public sealed class ThingIdsTests
{
    [Theory]
    [InlineData("service:production:checkout", "service", "production", "checkout")]
    [InlineData("host::web-01", "host", "", "web-01")]
    [InlineData("database:production:microsoft.sql_server SQL-01", "database", "production", "microsoft.sql_server SQL-01")]
    [InlineData("container::shop:api", "container", "", "shop:api")]
    [InlineData("job:production:WyJ0cmFjZSJd", "job", "production", "WyJ0cmFjZSJd")]
    [InlineData("check:production:0199f2d4-0000-7000-8000-000000000001", "check", "production", "0199f2d4-0000-7000-8000-000000000001")]
    public void TryParse_WellFormed_ReadsItsParts(string id, string kind, string environment, string name)
    {
        Assert.True(ThingIds.TryParse(id, out var thing));
        Assert.Equal(new ThingId(kind, environment, name), thing);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("service")]
    [InlineData("service:production")]
    [InlineData("service:production:")]
    [InlineData("printer:production:hp")]
    [InlineData("Service:production:checkout")]
    [InlineData("service:produc\ntion:checkout")]
    public void TryParse_Malformed_IsRefused(string? id)
    {
        Assert.False(ThingIds.TryParse(id, out _));
    }

    [Fact]
    public void TryParse_LongerThanTheLimit_IsRefused()
    {
        var id = "service:production:" + new string('a', ThingIds.MaxLength);

        Assert.False(ThingIds.TryParse(id, out _));
    }

    [Fact]
    public void ToString_Thing_IsItsId()
    {
        Assert.Equal("host::web-01", new ThingId("host", "", "web-01").ToString());
    }
}
