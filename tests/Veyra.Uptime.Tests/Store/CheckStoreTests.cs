using Npgsql;
using Veyra.Core.Uptime;
using Veyra.Testing;
using Veyra.Uptime.Checks;
using Veyra.Uptime.Store;

namespace Veyra.Uptime.Tests.Store;

[Collection(PostgresGroup.Name)]
public sealed class CheckStoreTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _now = new(2026, 12, 1, 10, 0, 0, TimeSpan.Zero);

    private static CheckSettings Http(string name = "Shop", string environment = "production") =>
        new(
            environment,
            name,
            CheckKinds.Http,
            "https://shop.example.com",
            null,
            "200-399",
            null,
            null,
            60,
            10,
            2,
            true);

    private static CheckSettings Service(string host, string service, string name = "Spooler") =>
        new("production", name, CheckKinds.WindowsService, host, service, null, null, null, 60, 10, 1, true);

    private async Task<CheckStore> StoreAsync()
    {
        NpgsqlDataSource database = await postgres.CreateMigratedDatabaseAsync(new UptimeMigrations());

        return new CheckStore(database);
    }

    [Fact]
    public async Task CreateAsync_NewCheck_IsWaitingAndListed()
    {
        var store = await StoreAsync();

        var created = await store.CreateAsync(Http(), "ana", _now, CancellationToken.None);
        var listed = await store.ListAsync(new CheckListQuery(null, null, null), CancellationToken.None);

        Assert.Equal(UptimeState.Waiting, created.State);
        Assert.Equal("ana", created.CreatedBy);
        Assert.Equal(created.Id, Assert.Single(listed).Id);
    }

    [Fact]
    public async Task CreateAsync_ShownOnTheMap_IsKeptAndOfferedToTheTopology()
    {
        var store = await StoreAsync();

        var created = await store.CreateAsync(Http() with { OnMap = true }, "ana", _now, CancellationToken.None);
        var health = await new UptimeHealth(store).ListAsync(CancellationToken.None);

        Assert.True((await store.GetAsync(created.Id, CancellationToken.None))!.Settings.OnMap);
        Assert.True(Assert.Single(health).OnMap);
    }

    [Fact]
    public async Task CreateAsync_NameTakenInTheEnvironmentInAnyCase_IsAConflict()
    {
        var store = await StoreAsync();
        await store.CreateAsync(Http("Shop"), "ana", _now, CancellationToken.None);

        await Assert.ThrowsAsync<CheckNameTakenException>(
            () => store.CreateAsync(Http("SHOP"), "ana", _now, CancellationToken.None));

        // Another environment may use the name.
        await store.CreateAsync(Http("Shop", "staging"), "ana", _now, CancellationToken.None);
    }

    [Fact]
    public async Task RecordAsync_FailuresReachingTheLimit_OpenAnOutageThatASuccessEnds()
    {
        var store = await StoreAsync();
        var check = await store.CreateAsync(Http(), "ana", _now, CancellationToken.None);

        await store.RecordAsync(check.Id, new RunOutcome(true, _now, 80, null, null), CancellationToken.None);
        await store.RecordAsync(check.Id, Failure(_now.AddMinutes(1)), CancellationToken.None);
        var down = await store.RecordAsync(check.Id, Failure(_now.AddMinutes(2)), CancellationToken.None);
        var up = await store.RecordAsync(
            check.Id,
            new RunOutcome(true, _now.AddMinutes(5), 90, null, null),
            CancellationToken.None);

        Assert.True(down!.OutageStarts);
        Assert.True(up!.OutageEnds);

        var outage = Assert.Single(
            await store.ListOutagesAsync(check.Id, _now, _now.AddHours(1), 10, CancellationToken.None));
        Assert.Equal(_now.AddMinutes(2), outage.StartedAt);
        Assert.Equal(_now.AddMinutes(5), outage.EndedAt);
        Assert.Equal("Connection refused", outage.Detail);

        var stored = await store.GetAsync(check.Id, CancellationToken.None);
        Assert.Equal(UptimeState.Up, stored!.State);
        Assert.Equal(90, stored.LastMs);
    }

    [Fact]
    public async Task UptimeAsync_DownForAQuarterOfTheRange_IsThreeQuarters()
    {
        var store = await StoreAsync();
        var check = await store.CreateAsync(Http() with { FailuresToDown = 1 }, "ana", _now, CancellationToken.None);

        await store.RecordAsync(check.Id, Failure(_now.AddMinutes(30)), CancellationToken.None);
        await store.RecordAsync(
            check.Id,
            new RunOutcome(true, _now.AddMinutes(45), 80, null, null),
            CancellationToken.None);

        var uptime = await store.UptimeAsync([check.Id], _now, _now.AddHours(1), CancellationToken.None);

        Assert.Equal(0.75, uptime[check.Id]!.Value, precision: 6);
    }

    [Fact]
    public async Task UptimeAsync_RangeBeforeTheCheckExisted_CountsOnlyFromItsStart()
    {
        var store = await StoreAsync();
        var check = await store.CreateAsync(Http() with { FailuresToDown = 1 }, "ana", _now, CancellationToken.None);

        await store.RecordAsync(check.Id, Failure(_now.AddMinutes(30)), CancellationToken.None);

        // Down from 10:30 to 11:00 of the 10:00 to 11:00 the check has existed for.
        var uptime = await store.UptimeAsync([check.Id], _now.AddDays(-1), _now.AddHours(1), CancellationToken.None);

        Assert.Equal(0.5, uptime[check.Id]!.Value, precision: 6);
    }

    [Fact]
    public async Task ListDueAsync_ChecksWhoseIntervalPassed_AreDueAndServicesNever()
    {
        var store = await StoreAsync();
        var ran = await store.CreateAsync(Http("Ran"), "ana", _now, CancellationToken.None);
        var fresh = await store.CreateAsync(Http("Fresh"), "ana", _now, CancellationToken.None);
        await store.CreateAsync(Service("win-01", "Spooler"), "ana", _now, CancellationToken.None);
        await store.RecordAsync(ran.Id, new RunOutcome(true, _now, 80, null, null), CancellationToken.None);

        var dueNow = await store.ListDueAsync(_now.AddSeconds(30), 10, CancellationToken.None);
        var dueLater = await store.ListDueAsync(_now.AddSeconds(61), 10, CancellationToken.None);

        Assert.Equal([fresh.Id], dueNow.Select(check => check.Id));
        Assert.Equal(2, dueLater.Count);
    }

    [Fact]
    public async Task RecordAsync_SameEventTwice_IsKeptOnceAndAnOlderOneDoesNotChangeTheState()
    {
        var store = await StoreAsync();
        var check = await store.CreateAsync(Service("win-01", "Spooler"), "ana", _now, CancellationToken.None);
        var stopped = new RunOutcome(false, _now.AddMinutes(10), null, "The service stopped.", null);
        var running = new RunOutcome(true, _now.AddMinutes(5), null, "The service is running.", null);

        await store.RecordAsync(check.Id, stopped, CancellationToken.None);
        var again = await store.RecordAsync(check.Id, stopped, CancellationToken.None);
        await store.RecordAsync(check.Id, running, CancellationToken.None);

        var stored = await store.GetAsync(check.Id, CancellationToken.None);
        var results = await store.ListResultsAsync(check.Id, null, 10, CancellationToken.None);

        Assert.Null(again);
        Assert.Equal(UptimeState.Down, stored!.State);
        Assert.Equal(2, results.Count);
    }

    [Fact]
    public async Task UpdateAsync_SwitchedOff_IsPausedAndEndsItsOutage()
    {
        var store = await StoreAsync();
        var check = await store.CreateAsync(Http() with { FailuresToDown = 1 }, "ana", _now, CancellationToken.None);
        await store.RecordAsync(check.Id, Failure(_now.AddMinutes(1)), CancellationToken.None);

        var paused = await store.UpdateAsync(
            check.Id,
            check.Settings with { Enabled = false },
            "ben",
            _now.AddMinutes(3),
            CancellationToken.None);

        Assert.Equal(UptimeState.Paused, paused!.State);
        Assert.Equal("ben", paused.UpdatedBy);
        var outage = Assert.Single(
            await store.ListOutagesAsync(check.Id, _now, _now.AddHours(1), 10, CancellationToken.None));
        Assert.Equal(_now.AddMinutes(3), outage.EndedAt);
    }

    [Fact]
    public async Task ListWatchedHostsAsync_HostsWithAServiceSwitchedOn_AreListedOnce()
    {
        var store = await StoreAsync();
        await store.CreateAsync(Service("win-01", "Spooler", "A"), "ana", _now, CancellationToken.None);
        await store.CreateAsync(Service("win-01", "W3SVC", "B"), "ana", _now, CancellationToken.None);
        await store.CreateAsync(
            Service("win-02", "Spooler", "C") with { Enabled = false },
            "ana",
            _now,
            CancellationToken.None);

        var hosts = await store.ListWatchedHostsAsync(CancellationToken.None);

        Assert.Equal(["win-01"], hosts);
    }

    [Fact]
    public async Task ListAsync_StateAndSearch_AreFilteredOnTheServer()
    {
        var store = await StoreAsync();
        var shop = await store.CreateAsync(
            Http("Shop") with { FailuresToDown = 1 },
            "ana",
            _now,
            CancellationToken.None);
        await store.CreateAsync(Http("Blog"), "ana", _now, CancellationToken.None);
        await store.RecordAsync(shop.Id, Failure(_now), CancellationToken.None);

        var down = await store.ListAsync(new CheckListQuery(null, UptimeState.Down, null), CancellationToken.None);
        var found = await store.ListAsync(new CheckListQuery(null, null, "blo"), CancellationToken.None);
        var elsewhere = await store.ListAsync(new CheckListQuery(["staging"], null, null), CancellationToken.None);

        Assert.Equal("Shop", Assert.Single(down).Settings.Name);
        Assert.Equal("Blog", Assert.Single(found).Settings.Name);
        Assert.Empty(elsewhere);
    }

    [Fact]
    public async Task CreateAsync_Watches_IsKeptAndOfferedToTheTopology()
    {
        var store = await StoreAsync();
        var watches = new CheckWatches(CheckWatches.Service, "shop-api");

        var created = await store.CreateAsync(Http() with { Watches = watches }, "ana", _now, CancellationToken.None);
        var health = await new UptimeHealth(store).ListAsync(CancellationToken.None);

        Assert.Equal(watches, (await store.GetAsync(created.Id, CancellationToken.None))!.Settings.Watches);
        Assert.Equal(watches, Assert.Single(health).Watches);
    }

    [Fact]
    public async Task ListAsync_Watches_IsOnlyTheChecksWatchingItInAnyCase()
    {
        var store = await StoreAsync();
        await store.CreateAsync(
            Http("Shop") with { Watches = new(CheckWatches.Service, "Shop-API") },
            "ana",
            _now,
            CancellationToken.None);
        await store.CreateAsync(
            Http("Blog") with { Watches = new(CheckWatches.Service, "blog") },
            "ana",
            _now,
            CancellationToken.None);
        await store.CreateAsync(
            Http("Shop host") with { Watches = new(CheckWatches.Host, "shop-api") },
            "ana",
            _now,
            CancellationToken.None);
        await store.CreateAsync(Http("Nothing"), "ana", _now, CancellationToken.None);

        var shop = await store.ListAsync(
            new CheckListQuery(null, null, null, new CheckWatches(CheckWatches.Service, "shop-api")),
            CancellationToken.None);

        Assert.Equal("Shop", Assert.Single(shop).Settings.Name);
    }

    [Fact]
    public async Task UpdateAsync_WatchesSomethingElse_IsStored()
    {
        var store = await StoreAsync();
        var check = await store.CreateAsync(Http(), "ana", _now, CancellationToken.None);
        var watches = new CheckWatches(CheckWatches.Host, "web-01");

        var updated = await store.UpdateAsync(
            check.Id,
            Http() with { Watches = watches },
            "ana",
            _now,
            CancellationToken.None);

        Assert.Equal(watches, updated!.Settings.Watches);
    }

    [Fact]
    public async Task CleanUpAsync_OldResultsAndEndedOutages_AreDeleted()
    {
        var store = await StoreAsync();
        var check = await store.CreateAsync(Http() with { FailuresToDown = 1 }, "ana", _now, CancellationToken.None);
        await store.RecordAsync(check.Id, Failure(_now), CancellationToken.None);
        await store.RecordAsync(
            check.Id,
            new RunOutcome(true, _now.AddMinutes(1), 80, null, null),
            CancellationToken.None);
        await store.RecordAsync(
            check.Id,
            new RunOutcome(true, _now.AddDays(2), 80, null, null),
            CancellationToken.None);

        await store.CleanUpAsync(_now.AddDays(1), _now.AddDays(1), CancellationToken.None);

        Assert.Single(await store.ListResultsAsync(check.Id, null, 10, CancellationToken.None));
        Assert.Empty(
            await store.ListOutagesAsync(check.Id, _now.AddDays(-1), _now.AddDays(3), 10, CancellationToken.None));
    }

    private static RunOutcome Failure(DateTimeOffset at) => new(false, at, null, "Connection refused", null);
}
