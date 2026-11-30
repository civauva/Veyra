using Veyra.Core.Alerts;
using Veyra.Core.Security;

namespace Veyra.Core.Tests.Security;

/// <summary>A person's reads cover only the environments their teams see (ADR 0047).</summary>
public sealed class ReadScopeTests
{
    private static readonly ReadScope _production = new(new HashSet<string> { "production" });

    private static readonly ReadScope _two = new(new HashSet<string> { "staging", "production" });

    private static readonly ReadScope _none = new(new HashSet<string>());

    [Fact]
    public void Sees_LimitedScope_OnlyItsEnvironmentsAndNotRecordsWithout()
    {
        Assert.True(_production.Sees("production"));
        Assert.False(_production.Sees("staging"));
        Assert.False(_production.Sees(null));
    }

    [Fact]
    public void Sees_Everything_EveryEnvironmentAndRecordsWithout()
    {
        Assert.True(ReadScope.Everything.Sees("staging"));
        Assert.True(ReadScope.Everything.Sees(null));
        Assert.False(ReadScope.Everything.IsLimited);
    }

    [Theory]
    [InlineData(new string[0], true)]
    [InlineData(new[] { "production" }, true)]
    [InlineData(new[] { " production " }, true)]
    [InlineData(new[] { "staging" }, false)]
    [InlineData(new[] { "production", "staging" }, false)]
    public void Allows_LimitedScope_OnlyWhatItSees(string[] requested, bool allowed)
    {
        Assert.Equal(allowed, _production.Allows(requested));
    }

    [Fact]
    public void Allows_ScopeWithNoEnvironment_NoNamedEnvironmentAndAReadOfNothing()
    {
        Assert.True(_none.Allows(null));
        Assert.False(_none.Allows(["production"]));
        Assert.Empty(_none.Narrow((string?)null)!);
    }

    [Fact]
    public void Allows_Everything_AnyRequest()
    {
        Assert.True(ReadScope.Everything.Allows(["anything"]));
        Assert.True(ReadScope.Everything.Allows(null));
    }

    [Fact]
    public void Narrow_NothingRequested_EveryEnvironmentSeenInOrder()
    {
        Assert.Equal(["production", "staging"], _two.Narrow((string?)null));
        Assert.Null(ReadScope.Everything.Narrow((string?)null));
        Assert.Null(ReadScope.Everything.Narrow(Array.Empty<string>()));
    }

    [Fact]
    public void Narrow_OneRequested_ThatOneTrimmed()
    {
        Assert.Equal(["staging"], _two.Narrow(" staging "));
        Assert.Equal(["elsewhere"], ReadScope.Everything.Narrow("elsewhere"));
    }

    [Fact]
    public void Narrow_RequestOutsideTheScope_Throws()
    {
        Assert.Throws<InvalidOperationException>(() => _production.Narrow("staging"));
        Assert.Throws<InvalidOperationException>(() => _none.Narrow(["production"]));
    }

    [Fact]
    public void Key_SameEnvironmentsInAnyOrder_SameKey()
    {
        var other = new ReadScope(new HashSet<string> { "production", "staging" });

        Assert.Equal(_two.Key, other.Key);
        Assert.NotEqual(_production.Key, _two.Key);
        Assert.NotEqual(ReadScope.Everything.Key, _none.Key);
    }

    [Fact]
    public void Scope_CallerAccess_IsItsEnvironments()
    {
        Assert.Same(ReadScope.Everything, CallerAccess.Everything.Scope);
        Assert.Empty(CallerAccess.Nobody.Scope.Narrow((string?)null)!);
    }

    [Fact]
    public void Of_SystemAndBlock_TheSystemsBlocksAndTheBlock()
    {
        var scope = ReadScope.Of(null, Set("system:shop", "host:production:web-01"), Systems());

        Assert.True(scope.IsLimited);
        Assert.Equal(
            ["database:production:pg-01", "host:production:web-01", "service:production:checkout"],
            scope.Blocks!.Ids.Order(StringComparer.Ordinal));
    }

    [Fact]
    public void Of_UnknownOrDeletedSystem_ResolvesToNothing()
    {
        var scope = ReadScope.Of(null, Set("system:gone"), Systems());

        Assert.Empty(scope.Blocks!.Ids);
        Assert.False(scope.SeesBlock(AlertBlockKind.Service, "production", "checkout"));
    }

    [Fact]
    public void Of_SystemsNotKnown_SystemsResolveToNothingButBlocksStay()
    {
        var scope = ReadScope.Of(null, Set("system:shop", "service:production:billing"), null);

        Assert.Equal(["service:production:billing"], scope.Blocks!.Ids);
    }

    [Fact]
    public void Of_EveryBlock_NoBlockLimitAndTheSameAsEnvironmentsAlone()
    {
        var scope = ReadScope.Of(Set("production"), null, Systems());

        Assert.Null(scope.Blocks);
        Assert.Equal(_production.Key, scope.Key);
        Assert.Same(ReadScope.Everything, ReadScope.Of(null, null, Systems()));
    }

    [Fact]
    public void SeesBlock_LimitedEnvironmentsAndBlocks_BothMustHold()
    {
        var scope = ReadScope.Of(
            Set("production"),
            Set("service:production:checkout", "service:staging:checkout"),
            null);

        Assert.True(scope.SeesBlock(AlertBlockKind.Service, "production", "checkout"));
        Assert.False(scope.SeesBlock(AlertBlockKind.Service, "staging", "checkout"));
        Assert.True(scope.SeesBlock("service:production:checkout"));
        Assert.False(scope.SeesBlock("service:staging:checkout"));
        Assert.True(ReadScope.Everything.SeesBlock("service::anything"));
    }

    [Fact]
    public void SeesBlockAnywhere_BlockListedInAnEnvironmentSeen_OnlyThen()
    {
        var scope = ReadScope.Of(
            Set("production"),
            Set("service:production:checkout", "service:staging:billing"),
            null);

        Assert.True(scope.SeesBlockAnywhere(AlertBlockKind.Service, "checkout"));
        Assert.False(scope.SeesBlockAnywhere(AlertBlockKind.Service, "billing"));
        Assert.False(scope.SeesBlockAnywhere(AlertBlockKind.Host, "checkout"));
        Assert.True(_production.SeesBlockAnywhere(AlertBlockKind.Service, "anything"));
    }

    [Fact]
    public void Key_DifferentBlocks_DifferentKeys()
    {
        var checkout = ReadScope.Of(Set("production"), Set("service:production:checkout"), null);
        var billing = ReadScope.Of(Set("production"), Set("service:production:billing"), null);
        var again = ReadScope.Of(Set("production"), Set("service:production:checkout"), null);

        Assert.NotEqual(checkout.Key, billing.Key);
        Assert.NotEqual(checkout.Key, _production.Key);
        Assert.Equal(checkout.Key, again.Key);
    }

    [Fact]
    public void WithSystems_CallerAccessWithASystem_ScopeHoldsItsBlocks()
    {
        var access = CallerAccess.Nobody with { Environments = null, Blocks = Set("system:shop") };

        Assert.Empty(access.Scope.Blocks!.Ids);
        Assert.True(access.WithSystems(Systems()).Scope.SeesBlock(AlertBlockKind.Service, "production", "checkout"));
    }

    private static HashSet<string> Set(params string[] values) => [.. values];

    private static Dictionary<string, IReadOnlySet<string>> Systems() => new()
    {
        ["shop"] = Set("service:production:checkout", "database:production:pg-01"),
    };
}
