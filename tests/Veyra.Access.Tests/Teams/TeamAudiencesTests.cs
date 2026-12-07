using Veyra.Access.Teams;
using Veyra.Core.Alerts;
using Veyra.Core.Security;
using Veyra.Testing;

namespace Veyra.Access.Tests.Teams;

/// <summary>Teams as audiences of alert messages, answered from the access cache (VEY-206, ADR 0065).</summary>
[Collection(PostgresGroup.Name)]
public class TeamAudiencesTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _now = new(2026, 12, 7, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task FindAsync_TeamWithBlocks_GivesItsScopeAndThatItMayViewAlerts()
    {
        await using var database = await AccessDatabase.CreateAsync(postgres);
        var store = new TeamStore(database);
        var team = Team("Databases", AreaLevel.View, ["production"], ["database:production:pg-main"]);
        await store.InsertAsync(team, _now, CancellationToken.None);

        var audience = await new TeamAudiences(new AccessCache(store)).FindAsync(team.Id, CancellationToken.None);

        Assert.NotNull(audience);
        Assert.Equal(("Databases", true), (audience.Name, audience.MayViewAlerts));
        Assert.True(audience.Scope.SeesBlock(AlertBlockKind.Database, "production", "pg-main"));
        Assert.False(audience.Scope.SeesBlock(AlertBlockKind.Service, "production", "orders"));
        Assert.False(audience.Scope.SeesBlock(AlertBlockKind.Database, "staging", "pg-main"));
    }

    [Fact]
    public async Task FindAsync_TeamWithoutAlerts_MayNotViewAlerts()
    {
        await using var database = await AccessDatabase.CreateAsync(postgres);
        var store = new TeamStore(database);
        var team = Team("Logs only", AreaLevel.None, null, null);
        await store.InsertAsync(team, _now, CancellationToken.None);

        var audience = await new TeamAudiences(new AccessCache(store)).FindAsync(team.Id, CancellationToken.None);

        Assert.False(audience!.MayViewAlerts);
    }

    [Fact]
    public async Task FindAsync_UnknownTeam_IsNull()
    {
        await using var database = await AccessDatabase.CreateAsync(postgres);

        var audience = await new TeamAudiences(new AccessCache(new TeamStore(database)))
            .FindAsync(Guid.NewGuid(), CancellationToken.None);

        Assert.Null(audience);
    }

    [Fact]
    public async Task FindAsync_TeamDeletedAfterItWasRead_IsNullOnceTheCacheForgets()
    {
        await using var database = await AccessDatabase.CreateAsync(postgres);
        var store = new TeamStore(database);
        var cache = new AccessCache(store);
        var audiences = new TeamAudiences(cache);
        var team = Team("Web", AreaLevel.View, null, null);
        await store.InsertAsync(team, _now, CancellationToken.None);
        await audiences.FindAsync(team.Id, CancellationToken.None);
        var before = audiences.Version;

        await store.DeleteAsync(team.Id, CancellationToken.None);
        var cached = await audiences.FindAsync(team.Id, CancellationToken.None);
        cache.Forget();
        var forgotten = await audiences.FindAsync(team.Id, CancellationToken.None);

        Assert.NotNull(cached);
        Assert.Null(forgotten);
        Assert.NotEqual(before, audiences.Version);
    }

    [Fact]
    public async Task FindAsync_TeamListsASystem_ResolvesItToTheSystemsBlocks()
    {
        await using var database = await AccessDatabase.CreateAsync(postgres);
        var store = new TeamStore(database);
        var team = Team("Checkout", AreaLevel.View, ["production"], ["system:checkout"]);
        await store.InsertAsync(team, _now, CancellationToken.None);
        var systems = new FixedSystems(new Dictionary<string, IReadOnlySet<string>>
        {
            ["checkout"] = new HashSet<string> { "service:production:orders" },
        });

        var audience = await new TeamAudiences(new AccessCache(store), systems)
            .FindAsync(team.Id, CancellationToken.None);

        Assert.True(audience!.Scope.SeesBlock(AlertBlockKind.Service, "production", "orders"));
        Assert.False(audience.Scope.SeesBlock(AlertBlockKind.Service, "production", "payments"));
    }

    private static Team Team(
        string name,
        AreaLevel alerts,
        IReadOnlyList<string>? environments,
        IReadOnlyList<string>? blocks) => new(
        Guid.CreateVersion7(),
        name,
        null,
        false,
        new Dictionary<AccessArea, AreaLevel> { [AccessArea.Logs] = AreaLevel.View, [AccessArea.Alerts] = alerts },
        false,
        false,
        false,
        false,
        environments,
        blocks,
        null);

    private sealed class FixedSystems(IReadOnlyDictionary<string, IReadOnlySet<string>> systems) : ISystemBlocks
    {
        public Task<IReadOnlyDictionary<string, IReadOnlySet<string>>> BlocksBySystemAsync(
            CancellationToken cancellationToken) => Task.FromResult(systems);
    }
}
