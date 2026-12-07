using Veyra.Core.LogKeeping;
using Veyra.Core.Telemetry;
using Veyra.Ingestion.Keeping;
using Veyra.Testing;

namespace Veyra.Ingestion.Tests.Keeping;

[Collection(PostgresGroup.Name)]
public sealed class LogDropRuleStoreTests(PostgresFixture postgres)
{
    [Fact]
    public async Task SaveAsync_Rules_ListsThemInOrderAndAppliesThemAtOnce()
    {
        var store = await StoreAsync();
        var chatty = new LogDropRule(Guid.NewGuid(), "level:debug AND service:chatty", true);
        var probes = new LogDropRule(Guid.NewGuid(), "service:health-probe", false);

        await store.SaveAsync([chatty, probes], CancellationToken.None);

        Assert.Equal([chatty, probes], await store.ListAsync(CancellationToken.None));
        Assert.Equal(chatty.Id, store.Filter.Match(Line("chatty", LogSeverity.Debug)));
    }

    [Fact]
    public async Task SaveAsync_ReorderedAndOneRemoved_KeepsTheNewOrder()
    {
        var store = await StoreAsync();
        var first = new LogDropRule(Guid.NewGuid(), "service:a", true);
        var second = new LogDropRule(Guid.NewGuid(), "service:b", true);
        var third = new LogDropRule(Guid.NewGuid(), "service:c", true);
        await store.SaveAsync([first, second, third], CancellationToken.None);

        await store.SaveAsync([third with { Enabled = false }, first], CancellationToken.None);

        Assert.Equal([third with { Enabled = false }, first], await store.ListAsync(CancellationToken.None));
        Assert.Null(store.Filter.Match(Line("c", LogSeverity.Information)));
    }

    [Fact]
    public async Task LoadAsync_RulesSavedBefore_CompilesThem()
    {
        var database = await postgres.CreateMigratedDatabaseAsync(new IngestionMigrations());
        var rule = new LogDropRule(Guid.NewGuid(), "service:chatty", true);
        await new LogDropRuleStore(database, TimeProvider.System).SaveAsync([rule], CancellationToken.None);
        var restarted = new LogDropRuleStore(database, TimeProvider.System);

        await restarted.LoadAsync(CancellationToken.None);

        Assert.Equal(rule.Id, restarted.Filter.Match(Line("chatty", LogSeverity.Information)));
    }

    private async Task<LogDropRuleStore> StoreAsync() =>
        new(await postgres.CreateMigratedDatabaseAsync(new IngestionMigrations()), TimeProvider.System);

    private static LogRecord Line(string service, LogSeverity severity) => new(
        DateTimeOffset.UnixEpoch,
        DateTimeOffset.UnixEpoch,
        severity,
        null,
        "line",
        service,
        "production",
        null,
        null,
        new Dictionary<string, string>(),
        new Dictionary<string, string>());
}
