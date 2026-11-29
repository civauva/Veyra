using Veyra.Alerting.Alerts;
using Veyra.Alerting.Ignores;
using Veyra.Core.Alerts;
using Veyra.Testing;

namespace Veyra.Alerting.Tests.Ignores;

[Collection(PostgresGroup.Name)]
public class AlertIgnoreStoreTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _noon = new(2026, 11, 27, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task SaveAsync_ThenList_ReturnsEveryField()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var store = new AlertIgnoreStore(database);
        var ignore = Ignore("web-01", "/boot") with { Until = _noon.AddDays(1), CreatedById = Guid.CreateVersion7() };

        var saved = await store.SaveAsync(ignore, CancellationToken.None);
        var listed = await store.ListAsync(_noon, null, null, null, CancellationToken.None);

        Assert.Equal(ignore, saved);
        Assert.Equal(ignore, Assert.Single(listed));
    }

    [Fact]
    public async Task SaveAsync_TheSameLineAgain_ReplacesItsEndAndAuthor()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var store = new AlertIgnoreStore(database);
        var first = await store.SaveAsync(Ignore("web-01", null), CancellationToken.None);

        var second = await store.SaveAsync(
            Ignore("web-01", null) with { Until = _noon.AddHours(1), CreatedByName = "Bo" },
            CancellationToken.None);

        var stored = Assert.Single(await store.ListAsync(_noon, null, null, null, CancellationToken.None));
        Assert.Equal(first.Id, second.Id);
        Assert.Equal(_noon.AddHours(1), stored.Until);
        Assert.Equal("Bo", stored.CreatedByName);
    }

    [Fact]
    public async Task ListAsync_LeavesOutEndedIgnoresAndFiltersByRuleAndTarget()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var store = new AlertIgnoreStore(database);
        await store.SaveAsync(Ignore("web-01", "/boot"), CancellationToken.None);
        await store.SaveAsync(Ignore("web-02", null), CancellationToken.None);
        await store.SaveAsync(Ignore("web-03", null) with { Until = _noon.AddMinutes(-1) }, CancellationToken.None);
        await store.SaveAsync(
            Ignore("web-01", null) with { Rule = AlertRules.DiskFilling },
            CancellationToken.None);

        var all = await store.ListAsync(_noon, null, null, null, CancellationToken.None);
        var ofRule = await store.ListAsync(_noon, AlertRules.DiskSpace, null, null, CancellationToken.None);
        var ofTarget = await store.ListAsync(_noon, null, AlertBlockKind.Host, "web-01", CancellationToken.None);

        Assert.Equal(3, all.Count);
        Assert.Equal(["web-01", "web-02"], ofRule.Select(ignore => ignore.Name).Order());
        Assert.Equal(
            [AlertRules.DiskFilling, AlertRules.DiskSpace],
            ofTarget.Select(ignore => ignore.Rule).Order());
    }

    [Fact]
    public async Task DeleteAsync_RemovesTheIgnore()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var store = new AlertIgnoreStore(database);
        var ignore = await store.SaveAsync(Ignore("web-01", null), CancellationToken.None);

        Assert.True(await store.DeleteAsync(ignore.Id, CancellationToken.None));
        Assert.False(await store.DeleteAsync(ignore.Id, CancellationToken.None));
        Assert.Empty(await store.ListAsync(_noon, null, null, null, CancellationToken.None));
    }

    [Fact]
    public async Task DeleteEndedAsync_KeepsIgnoresThatHold()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var store = new AlertIgnoreStore(database);
        await store.SaveAsync(Ignore("ended", null) with { Until = _noon.AddMinutes(-1) }, CancellationToken.None);
        await store.SaveAsync(Ignore("timed", null) with { Until = _noon.AddMinutes(1) }, CancellationToken.None);
        await store.SaveAsync(Ignore("forever", null), CancellationToken.None);

        var deleted = await store.DeleteEndedAsync(_noon, CancellationToken.None);

        Assert.Equal(1, deleted);
        Assert.Equal(
            ["forever", "timed"],
            (await store.ListAsync(_noon.AddYears(-1), null, null, null, CancellationToken.None))
                .Select(ignore => ignore.Name)
                .Order());
    }

    private static AlertIgnore Ignore(string host, string? part) => new(
        Guid.CreateVersion7(),
        AlertRules.DiskSpace,
        AlertBlockKind.Host,
        host,
        part,
        null,
        _noon.AddHours(-1),
        null,
        "Ana");
}
