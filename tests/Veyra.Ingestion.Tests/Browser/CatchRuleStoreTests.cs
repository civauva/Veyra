using System.Security.Cryptography;
using System.Text;
using Microsoft.Extensions.Time.Testing;
using Veyra.Core.Traces.Catching;
using Veyra.Ingestion.Browser;
using Veyra.Testing;

namespace Veyra.Ingestion.Tests.Browser;

/// <summary>Catch rules are kept, counted, ended, and served to browsers (ADR 0086).</summary>
[Collection(PostgresGroup.Name)]
public sealed class CatchRuleStoreTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _now = new(2026, 12, 15, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task CreateAsync_RuleForEveryVisitor_ListsItAndServesItWithoutACode()
    {
        var (store, _) = await StoreAsync();

        var created = await store.CreateAsync(Rule() with { Action = "Save order", MaxTraces = 20 }, default);

        Assert.Null(created!.Code);
        Assert.Null(created.Rule.CodeHash);
        Assert.Equal([created.Rule], await store.ListAsync("shop-web", "production", default));
        Assert.Equal(
            [created.Rule.Id],
            (await store.ActiveAsync("shop-web", "production", default)).Select(rule => rule.Id));
    }

    [Fact]
    public async Task CreateAsync_RuleForOneBrowser_KeepsOnlyTheHashOfItsCode()
    {
        var (store, _) = await StoreAsync();

        var created = await store.CreateAsync(Rule() with { OnlyMine = true }, default);

        Assert.NotNull(created!.Code);
        Assert.True(created.Code.Length >= 20);
        Assert.Equal(Hash(created.Code), created.Rule.CodeHash);
        Assert.DoesNotContain(
            created.Code,
            (await store.ListAsync("shop-web", "production", default)).Select(rule => rule.CodeHash));
    }

    [Fact]
    public async Task CreateAsync_TenActive_RefusesTheEleventh()
    {
        var (store, _) = await StoreAsync();

        for (var index = 0; index < CatchRuleStore.MaxActive; index++)
        {
            Assert.NotNull(await store.CreateAsync(Rule(), default));
        }

        Assert.Null(await store.CreateAsync(Rule(), default));

        // Another app has its own ten.
        Assert.NotNull(await store.CreateAsync(Rule() with { Service = "admin-web" }, default));
    }

    [Fact]
    public async Task AddCaughtAsync_ReachingItsCount_EndsTheRule()
    {
        var (store, clock) = await StoreAsync();
        var created = await store.CreateAsync(Rule() with { MaxTraces = 3 }, default);

        await store.AddCaughtAsync(new Dictionary<Guid, int> { [created!.Rule.Id] = 3 }, default);
        clock.Advance(TimeSpan.FromSeconds(16));

        Assert.Empty(await store.ActiveAsync("shop-web", "production", default));
        Assert.Equal(3, Assert.Single(await store.ListAsync("shop-web", "production", default)).Caught);
    }

    [Fact]
    public async Task ActiveAsync_PastItsEnd_ServesItNoLonger()
    {
        var (store, clock) = await StoreAsync();
        await store.CreateAsync(Rule(), default);

        clock.Advance(TimeSpan.FromMinutes(31));

        Assert.Empty(await store.ActiveAsync("shop-web", "production", default));
        Assert.Single(await store.ListAsync("shop-web", "production", default));
    }

    [Fact]
    public async Task StopAsync_ActiveRule_EndsItAtOnceAndFreesItsPlace()
    {
        var (store, _) = await StoreAsync();
        var created = await store.CreateAsync(Rule(), default);

        var stopped = await store.StopAsync(created!.Rule.Id, default);

        Assert.Equal(_now, stopped!.StoppedAt);
        Assert.Empty(await store.ActiveAsync("shop-web", "production", default));
        Assert.Null(await store.StopAsync(Guid.NewGuid(), default));
    }

    [Fact]
    public async Task ListAsync_RuleEndedMoreThanADayAgo_IsNoLongerListed()
    {
        var (store, clock) = await StoreAsync();
        await store.CreateAsync(Rule(), default);

        clock.Advance(TimeSpan.FromHours(25));

        Assert.Empty(await store.ListAsync("shop-web", "production", default));
    }

    private static NewCatchRule Rule() => new(
        "shop-web",
        "production",
        null,
        null,
        false,
        null,
        false,
        null,
        _now.AddMinutes(30),
        Guid.NewGuid(),
        "Dana");

    private static string Hash(string code) =>
        Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(code)));

    private async Task<(CatchRuleStore Store, FakeTimeProvider Clock)> StoreAsync()
    {
        var clock = new FakeTimeProvider(_now);
        var database = await postgres.CreateMigratedDatabaseAsync(new IngestionMigrations());

        return (new CatchRuleStore(database, clock), clock);
    }
}
