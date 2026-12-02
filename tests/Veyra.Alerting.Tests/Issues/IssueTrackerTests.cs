using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Veyra.Alerting.Issues;
using Veyra.Testing;

namespace Veyra.Alerting.Tests.Issues;

/// <summary>
/// Errors become issues as they arrive, and issues come back when resolved too early (VEY-98, ADR 0036).
/// </summary>
[Collection(PostgresGroup.Name)]
public class IssueTrackerTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _noon = new(2026, 11, 30, 12, 0, 0, TimeSpan.Zero);

    private readonly FakeTimeProvider _clock = new(_noon);

    private readonly FakeExceptionRecords _records = new();

    [Fact]
    public async Task RunAsync_NewErrors_BecomeIssuesWithTheirCountsUsersRoutesAndReleases()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _records.Add(_noon.AddHours(-2), user: "lena", route: "/orders", version: "1.0.0");
        _records.Add(_noon.AddHours(-1), user: "tom", route: "/orders", version: "1.1.0");
        _records.Add(_noon.AddMinutes(-5), user: "lena", route: "/cart", version: "1.1.0");
        _records.Add(_noon, type: "System.NullReferenceException", function: "CartController.Get");

        await Tracker(database).RunAsync(default);

        var issues = await Store(database).ListAsync(Window(), default);
        Assert.Equal(2, issues.Count);
        var psp = issues[0];
        Assert.Equal(
            ("shop-api", "System.TimeoutException", "PspClient.Authorize"),
            (psp.Issue.Service, psp.Issue.Type, psp.Issue.Function));
        Assert.Equal((3L, 3L, 2), (psp.Issue.Occurrences, psp.InRange, psp.Users));
        Assert.Equal(("1.0.0", "1.1.0"), (psp.Issue.FirstVersion, psp.Issue.LastVersion));
        Assert.Equal((_noon.AddHours(-2), _noon.AddMinutes(-5)), (psp.Issue.FirstSeen, psp.Issue.LastSeen));
        Assert.Equal(IssueState.Open, psp.Issue.State);
        // First seen in 1.0.0, while the service now runs 1.1.0: not new in its latest release.
        Assert.False(psp.NewInRelease);
        Assert.Equal("The PSP did not answer within <n> ms", psp.Issue.Message);

        var detail = await Store(database).FindAsync(psp.Issue.Id, Window(), default);
        Assert.Equal([("/orders", 2L), ("/cart", 1L)], detail!.Routes.Select(route => (route.Route, route.Count)));
    }

    [Fact]
    public async Task RunAsync_Again_ReadsOnlyTheRecordsAfterItsBookmark()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _records.Add(_noon.AddMinutes(-10));
        await Tracker(database).RunAsync(default);
        _records.Add(_noon.AddMinutes(-1));

        await Tracker(database).RunAsync(default);

        var issue = Assert.Single(await Store(database).ListAsync(Window(), default));
        Assert.Equal(2, issue.Issue.Occurrences);
    }

    [Fact]
    public async Task ApplyAsync_BatchReadFromAnOldBookmark_IsNotCountedTwice()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _records.Add(_noon.AddMinutes(-1));
        var batch = IssueTracker.Sightings(_records.Records);
        var store = Store(database);

        // Two instances read the same batch from the same bookmark; the second one to write finds it moved.
        var first = await store.ApplyAsync(batch, 0, 1, default);
        var second = await store.ApplyAsync(batch, 0, 1, default);

        Assert.Equal((true, false), (first, second));
        Assert.Equal(1, Assert.Single(await store.ListAsync(Window(), default)).Issue.Occurrences);
    }

    [Fact]
    public async Task RunAsync_ResolvedIssueSeenAgain_ReopensAsARegressionInItsRelease()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _records.Add(_noon.AddHours(-3), version: "1.0.0");
        await Tracker(database).RunAsync(default);
        var issue = Assert.Single(await Store(database).ListAsync(Window(), default));
        _clock.Advance(TimeSpan.FromMinutes(1));
        await Store(database).ChangeAsync(issue.Issue.Id, IssueState.Resolved, Guid.NewGuid(), "Ana", default);

        // An error from before the resolve arrives late: it is counted, but does not reopen the issue.
        _records.Add(_noon.AddHours(-1), version: "1.0.0");
        await Tracker(database).RunAsync(default);
        var stillResolved = await Store(database).FindAsync(issue.Issue.Id, Window(), default);

        _records.Add(_noon.AddMinutes(5), version: "1.1.0");
        _clock.Advance(TimeSpan.FromMinutes(10));
        await Tracker(database).RunAsync(default);
        var regressed = await Store(database).FindAsync(issue.Issue.Id, Window(), default);

        Assert.Equal(
            (IssueState.Resolved, "1.0.0", "Ana"),
            (stillResolved!.Issue.State, stillResolved.Issue.ResolvedVersion, stillResolved.Issue.StateChangedBy));
        Assert.Equal(IssueState.Open, regressed!.Issue.State);
        Assert.Equal("1.1.0", regressed.Issue.RegressedVersion);
        Assert.NotNull(regressed.Issue.RegressedAt);
        Assert.Equal(3, regressed.Issue.Occurrences);
    }

    [Fact]
    public async Task RunAsync_IgnoredIssueSeenAgain_StaysIgnoredAndCounts()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _records.Add(_noon.AddHours(-3));
        await Tracker(database).RunAsync(default);
        var issue = Assert.Single(await Store(database).ListAsync(Window(), default));
        await Store(database).ChangeAsync(issue.Issue.Id, IssueState.Ignored, null, "Ana", default);

        _records.Add(_noon);
        _clock.Advance(TimeSpan.FromMinutes(1));
        await Tracker(database).RunAsync(default);

        var after = await Store(database).FindAsync(issue.Issue.Id, Window(), default);
        Assert.Equal((IssueState.Ignored, 2L), (after!.Issue.State, after.Issue.Occurrences));
        Assert.Null(after.Issue.RegressedAt);
    }

    [Fact]
    public async Task ListAsync_StateAndWindow_KeepOnlyThoseIssues_CountingTheWindowAlone()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _records.Add(_noon.AddDays(-3));
        _records.Add(_noon.AddMinutes(-30));
        _records.Add(_noon.AddDays(-3), type: "System.Exception", function: "Old.Thing");
        await Tracker(database).RunAsync(default);
        var store = Store(database);

        var lastHour = await store.ListAsync(Window() with { From = _noon.AddHours(-1) }, default);
        var resolved = await store.ListAsync(Window() with { State = IssueState.Resolved }, default);

        var issue = Assert.Single(lastHour);
        Assert.Equal((2L, 1L), (issue.Issue.Occurrences, issue.InRange));
        Assert.Equal(1, issue.Trend.Sum());
        Assert.Empty(resolved);
    }

    [Fact]
    public async Task ListNewAndRegressedAsync_Week_CountsAndListsOnlyIssuesThatBeganOrCameBackInIt()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _records.Add(_noon.AddDays(-10));
        _records.Add(_noon.AddDays(-10), type: "System.Exception", function: "Old.Thing");
        await Tracker(database).RunAsync(default);
        var store = Store(database);
        var old = (await store.ListAsync(Window() with { From = _noon.AddDays(-11) }, default))
            .Single(issue => issue.Issue.Type == "System.Exception");
        await store.ChangeAsync(old.Issue.Id, IssueState.Resolved, Guid.NewGuid(), "Ana", default);

        // The first only happens again, the second comes back after it was resolved, and a third begins.
        _clock.Advance(TimeSpan.FromMinutes(1));
        _records.Add(_noon.AddMinutes(2));
        _records.Add(_noon.AddMinutes(2), type: "System.Exception", function: "Old.Thing");
        _records.Add(_noon.AddMinutes(2), type: "System.NullReferenceException", function: "Cart.Get");
        _records.Add(_noon.AddMinutes(3), type: "System.NullReferenceException", function: "Cart.Get");
        _clock.Advance(TimeSpan.FromMinutes(10));
        await Tracker(database).RunAsync(default);

        var week = await store.ListNewAndRegressedAsync(_noon.AddDays(-7), _noon.AddHours(1), 10, default);

        Assert.Equal((1, 1), (week.New, week.Regressed));
        Assert.Equal(
            [("System.NullReferenceException", 2L), ("System.Exception", 1L)],
            week.Busiest.Select(issue => (issue.Issue.Type, issue.InRange)));
    }

    [Fact]
    public async Task ListAsync_IssueFirstSeenInTheServicesLatestRelease_IsNewInIt()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _records.Add(_noon.AddHours(-2), version: "1.0.0");
        _records.Add(_noon.AddHours(-1), type: "System.NullReferenceException", function: "Cart.Get", version: "1.1.0");
        await Tracker(database).RunAsync(default);

        var issues = await Store(database).ListAsync(Window(), default);

        Assert.Equal(
            [("System.NullReferenceException", true), ("System.TimeoutException", false)],
            issues.Select(issue => (issue.Issue.Type, issue.NewInRelease)).OrderBy(issue => issue.Type));
    }

    [Fact]
    public async Task RunAsync_OldHoursAndIssues_AreDeleted()
    {
        await using var database = await AlertingDatabase.CreateAsync(postgres);
        _records.Add(_noon.AddDays(-100), type: "System.Exception", function: "Gone.Long.Ago");
        _records.Add(_noon.AddDays(-40));
        _records.Add(_noon.AddMinutes(-1));

        await Tracker(database).RunAsync(default);

        var all = await Store(database).ListAsync(Window() with { From = _noon.AddDays(-200) }, default);
        var issue = Assert.Single(all);
        Assert.Equal((2L, 1L), (issue.Issue.Occurrences, issue.InRange));
    }

    private IssueTracker Tracker(NpgsqlDataSource database) => new(_records, Store(database), _clock);

    private IssueStore Store(NpgsqlDataSource database) => new(database, _clock);

    private static IssueQuery Window() =>
        new(_noon.AddDays(-1), _noon.AddMinutes(1), Environments: null, Service: null, State: null);
}
