using Veyra.Alerting.NPlusOne;
using Veyra.Core.Traces;
using Veyra.Testing;

namespace Veyra.Alerting.Tests.NPlusOne;

/// <summary>The stored N+1 findings of each service, route, and statement (VEY-99, ADR 0039).</summary>
[Collection(PostgresGroup.Name)]
public class NPlusOneFindingStoreTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _noon = new(2026, 11, 30, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task RecordAsync_SameStatementAgain_KeepsTheFirstSightingAndTheMostCalls()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var store = new NPlusOneFindingStore(database);

        await store.RecordAsync("production", "shop-api", [Call("/orders", "SELECT customers", 24)], _noon, default);
        await store.RecordAsync(
            "production",
            "shop-api",
            [Call("/orders", "SELECT customers", 12)],
            _noon.AddMinutes(5),
            default);

        var finding = Assert.Single(await store.ListAsync(Query(), default));
        Assert.Equal(
            ("production", "GET", "/orders", "SELECT customers"),
            (finding.Environment, finding.Method, finding.Route, finding.Statement));
        Assert.Equal((_noon, _noon.AddMinutes(5)), (finding.FirstSeen, finding.LastSeen));
        Assert.Equal((24, 12, 2), (finding.MostCalls, finding.LatestCalls, finding.Reads));
        Assert.Null(finding.GoneAt);
    }

    [Fact]
    public async Task RecordAsync_ReadWithoutTheRepeats_MarksItGone_AndARepeatBringsItBack()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var store = new NPlusOneFindingStore(database);
        await store.RecordAsync("production", "shop-api", [Call("/orders", "SELECT customers", 24)], _noon, default);

        await store.RecordAsync("production", "shop-api", [], _noon.AddMinutes(5), default);
        var gone = Assert.Single(await store.ListAsync(Query(), default));
        await store.RecordAsync(
            "production",
            "shop-api",
            [Call("/orders", "SELECT customers", 11)],
            _noon.AddMinutes(10),
            default);
        var back = Assert.Single(await store.ListAsync(Query(), default));

        Assert.Equal(_noon.AddMinutes(5), gone.GoneAt);
        Assert.Null(back.GoneAt);
        Assert.Equal(_noon.AddMinutes(10), back.CameBackAt);
    }

    [Fact]
    public async Task RecordAsync_AnotherServiceOrEnvironment_LeavesTheFindingAsItIs()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var store = new NPlusOneFindingStore(database);
        await store.RecordAsync("production", "shop-api", [Call("/orders", "SELECT customers", 24)], _noon, default);

        await store.RecordAsync("staging", "shop-api", [], _noon.AddMinutes(5), default);
        await store.RecordAsync("production", "billing", [], _noon.AddMinutes(5), default);

        Assert.Null(Assert.Single(await store.ListAsync(Query(), default)).GoneAt);
    }

    [Fact]
    public async Task ListAsync_FiltersByServiceEnvironmentAndWindow_StillFoundAndNewestFirst()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var store = new NPlusOneFindingStore(database);
        await store.RecordAsync("production", "shop-api", [Call("/cart", "SELECT cart", 40)], _noon, default);
        await store.RecordAsync(
            "production",
            "shop-api",
            [Call("/orders", "SELECT customers", 12)],
            _noon.AddMinutes(5),
            default);
        await store.RecordAsync("staging", "shop-api", [Call("/orders", "SELECT items", 30)], _noon, default);
        await store.RecordAsync("production", "billing", [Call("/pay", "SELECT card", 30)], _noon, default);

        // The read at five past found only the customers, so the cart is gone and comes after what is still found.
        var production = await store.ListAsync(Query(environment: "production"), default);
        var every = await store.ListAsync(Query(), default);
        var before = await store.ListAsync(
            Query() with { From = _noon.AddHours(-2), To = _noon.AddHours(-1) },
            default);

        Assert.Equal(["SELECT customers", "SELECT cart"], production.Select(finding => finding.Statement));
        Assert.Equal(
            ["SELECT customers", "SELECT items", "SELECT cart"],
            every.Select(finding => finding.Statement));
        Assert.Empty(before);
    }

    [Fact]
    public async Task ListFoundInAsync_Week_CountsAndListsTheNewAndTheReturned_MostCallsFirst()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var store = new NPlusOneFindingStore(database);
        var weekAgo = _noon.AddDays(-7);
        await store.RecordAsync("production", "shop-api", [Call("/orders", "SELECT old", 20)], weekAgo.AddDays(-3), default);
        await store.RecordAsync("production", "billing", [Call("/pay", "SELECT gone", 15)], weekAgo.AddDays(-3), default);
        await store.RecordAsync("production", "billing", [], weekAgo.AddDays(-2), default);

        // In the week: one begins, one comes back after it was gone, and the old one is only found again.
        await store.RecordAsync(
            "production",
            "shop-api",
            [Call("/orders", "SELECT old", 22), Call("/cart", "SELECT new", 40)],
            _noon.AddDays(-1),
            default);
        await store.RecordAsync("production", "billing", [Call("/pay", "SELECT gone", 15)], _noon.AddDays(-1), default);

        var week = await store.ListFoundInAsync(weekAgo, _noon, 10, default);

        Assert.Equal(2, week.Found);
        Assert.Equal(["SELECT new", "SELECT gone"], week.Busiest.Select(finding => finding.Statement));
    }

    [Fact]
    public async Task RecordAsync_LongStatement_IsCut()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var store = new NPlusOneFindingStore(database);
        var statement = "SELECT " + new string('x', 2_000);

        await store.RecordAsync("production", "shop-api", [Call("/orders", statement, 24)], _noon, default);

        var finding = Assert.Single(await store.ListAsync(Query(), default));
        Assert.Equal(NPlusOneFindingStore.MaxStatement, finding.Statement.Length);
        Assert.EndsWith("…", finding.Statement, StringComparison.Ordinal);
    }

    [Fact]
    public async Task DeleteBeforeAsync_DropsFindingsNotSeenSince()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        var store = new NPlusOneFindingStore(database);
        await store.RecordAsync("production", "shop-api", [Call("/old", "SELECT old", 24)], _noon.AddDays(-91), default);
        await store.RecordAsync("production", "billing", [Call("/new", "SELECT new", 24)], _noon, default);

        var deleted = await store.DeleteBeforeAsync(_noon - NPlusOneFindingStore.Kept, default);

        Assert.Equal(1, deleted);
        Assert.Equal(
            ["SELECT new"],
            (await store.ListAsync(
                new NPlusOneFindingQuery("billing", null, _noon.AddDays(-100), _noon, 50),
                default)).Select(finding => finding.Statement));
    }

    private static NPlusOneFindingQuery Query(string? environment = null) =>
        new("shop-api", environment is null ? null : [environment], _noon.AddHours(-1), _noon.AddHours(1), 50);

    private static RouteCall Call(string route, string target, int most) => new(
        route,
        "GET",
        RouteCallKind.Database,
        target,
        RouteRequests: 40,
        Requests: 12,
        Calls: most * 12,
        MostPerRequest: most,
        Total: TimeSpan.FromSeconds(3),
        P95: TimeSpan.FromMilliseconds(4));
}
