using Veyra.Core.Alerts;
using Veyra.Core.Security;

namespace Veyra.Core.Tests.Security;

/// <summary>Within their environments, a person sees only the blocks their teams list (ADR 0047).</summary>
public sealed class VisibleBlocksTests
{
    private static readonly VisibleBlocks _blocks = new(
    [
        "service:production:checkout",
        "host:production:web-01",
        "database:production:microsoft.sql_server sql-01",
        "external::adyen.com",
    ]);

    [Theory]
    [InlineData(AlertBlockKind.Service, "production", "checkout", true)]
    [InlineData(AlertBlockKind.Service, "staging", "checkout", false)]
    [InlineData(AlertBlockKind.Service, "production", "billing", false)]
    [InlineData(AlertBlockKind.Service, null, "checkout", false)]
    [InlineData(AlertBlockKind.Host, "production", "web-01", true)]
    [InlineData(AlertBlockKind.Host, "production", "web-02", false)]
    [InlineData(AlertBlockKind.Database, "production", "microsoft.sql_server sql-01", true)]
    [InlineData(AlertBlockKind.Container, "production", "web-01", false)]
    public void Sees_Block_OnlyWhatIsListedInItsEnvironment(
        AlertBlockKind kind,
        string? environment,
        string name,
        bool seen)
    {
        Assert.Equal(seen, _blocks.Sees(kind, environment, name));
    }

    [Fact]
    public void Sees_HostThatNamesNoEnvironment_SeenWhenListedInAnyEnvironment()
    {
        Assert.True(_blocks.Sees(AlertBlockKind.Host, null, "web-01"));
        Assert.True(_blocks.Sees(AlertBlockKind.Database, null, "microsoft.sql_server sql-01"));
        Assert.False(_blocks.Sees(AlertBlockKind.Host, null, "web-02"));
    }

    [Theory]
    [InlineData("service:production:checkout", true)]
    [InlineData("service:staging:checkout", false)]
    [InlineData("host::web-01", true)]
    [InlineData("external::adyen.com", true)]
    [InlineData("external::stripe.com", false)]
    [InlineData("agent::sql-agent", false)]
    [InlineData("nonsense", false)]
    public void Sees_Id_ByKindEnvironmentAndName(string id, bool seen)
    {
        Assert.Equal(seen, _blocks.Sees(id));
    }

    [Fact]
    public void Names_Kind_TheNamesListedOfIt()
    {
        Assert.Equal(["checkout"], _blocks.Names(AlertBlockKind.Service));
        Assert.Equal(["web-01"], _blocks.Names(AlertBlockKind.Host));
        Assert.Empty(_blocks.Names(AlertBlockKind.Container));
    }

    [Fact]
    public void Keys_Blocks_KindNumberEnvironmentAndNameWithEnvironmentlessHosts()
    {
        Assert.Equal(
            [
                "1:production:checkout",
                "2::web-01",
                "2:production:web-01",
                "3::microsoft.sql_server sql-01",
                "3:production:microsoft.sql_server sql-01",
            ],
            _blocks.Keys);
    }

    [Fact]
    public void Key_SameBlocksInAnyOrder_SameKey()
    {
        var reordered = new VisibleBlocks(_blocks.Ids.Reverse());

        Assert.Equal(_blocks.Key, reordered.Key);
        Assert.NotEqual(_blocks.Key, new VisibleBlocks(["service:production:checkout"]).Key);
    }

    [Fact]
    public void Sees_EveryBlockOfAnEnvironment_ThatEnvironmentButNotAHostThatNamesNone()
    {
        var blocks = new VisibleBlocks(["service:staging:checkout"], ["production"]);

        Assert.True(blocks.Sees(AlertBlockKind.Service, "production", "billing"));
        Assert.True(blocks.Sees("database:production:postgresql pg-01"));
        Assert.True(blocks.Sees(AlertBlockKind.Service, "staging", "checkout"));
        Assert.False(blocks.Sees(AlertBlockKind.Service, "staging", "billing"));
        Assert.False(blocks.Sees(AlertBlockKind.Host, null, "web-01"));
        Assert.Equal(["production"], blocks.EveryBlockOf);
        Assert.NotEqual(new VisibleBlocks(["service:staging:checkout"]).Key, blocks.Key);
    }

    [Fact]
    public void Id_Block_KindEnvironmentAndName()
    {
        Assert.Equal("service:production:checkout", VisibleBlocks.Id(AlertBlockKind.Service, "production", "checkout"));
        Assert.Equal("host::web-01", VisibleBlocks.Id(AlertBlockKind.Host, null, "web-01"));
    }
}
