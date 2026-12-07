using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Veyra.Core.LogQueries;
using Veyra.Storage.Logs;
using Veyra.Testing;

namespace Veyra.Storage.Tests.Logs;

/// <summary>
/// Veyra chooses the indexed properties from the queries people run (ADR 0063): the uses counted in memory are written
/// each minute, the choice reads them once an hour and indexes what qualifies within the budget, and an Admin pins or
/// forbids. A refused query's hint reads where a property stands.
/// </summary>
[Collection(PostgresGroup.Name)]
public class LogPropertyChoiceTests(PostgresFixture postgres)
{
    private static readonly DateTimeOffset _day = new(2026, 11, 9, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public async Task ChooseAsync_SearchedOnTwoDays_IndexesItAndSaysWhy()
    {
        await using var database = await CreateAsync();
        var clock = new FakeTimeProvider(_day.AddDays(-1));
        var properties = Properties(database, clock);

        await SearchAsync(database, clock, "Elapsed>2000");
        clock.Advance(TimeSpan.FromDays(1));
        await SearchAsync(database, clock, "Elapsed>3000");
        await properties.ChooseAsync(default);

        var chosen = Assert.Single((await properties.ReadAsync(default)).Indexed);
        Assert.Equal(
            ("Elapsed", LogPropertyKind.Number, false, "Veyra", 2, 2L),
            (chosen.Name, chosen.Kind, chosen.Pinned, chosen.AddedBy, chosen.DaysUsed, chosen.Queries));
        Assert.Equal("Searched on 2 of the last 7 days, in 2 queries.", chosen.Reason);
    }

    [Fact]
    public async Task ChooseAsync_BudgetFull_ListsTheRestAsCandidates()
    {
        await using var database = await CreateAsync();
        var clock = new FakeTimeProvider(_day.AddDays(-1));
        var properties = Properties(database, clock, budget: 1);

        await SearchAsync(database, clock, "Elapsed>2000 Tenant:ac*", "Region>m");
        clock.Advance(TimeSpan.FromDays(1));
        await SearchAsync(database, clock, "Elapsed>2000 Tenant:ac*", "Elapsed>1");
        await properties.ChooseAsync(default);

        var readout = await properties.ReadAsync(default);
        Assert.Equal(["Elapsed"], readout.Indexed.Select(property => property.Name));
        Assert.Equal(
            [("Tenant", true), ("Region", false)],
            readout.Candidates.Select(candidate => (candidate.Name, candidate.Qualifies)));
        Assert.Equal((1, LogPropertyNames.Most), (readout.Budget, readout.Most));
    }

    [Fact]
    public async Task ForbidAsync_PinnedProperty_DropsItAndNeverChoosesIt()
    {
        await using var database = await CreateAsync();
        var clock = new FakeTimeProvider(_day.AddDays(-1));
        var properties = Properties(database, clock);
        await properties.PinAsync("Tenant", LogPropertyKind.Text, "ada", default);

        Assert.True(await properties.ForbidAsync("Tenant", "ada", default));
        Assert.False(await properties.ForbidAsync("Tenant", "ada", default));
        await SearchAsync(database, clock, "Tenant:ac*");
        clock.Advance(TimeSpan.FromDays(1));
        await SearchAsync(database, clock, "Tenant:ac*");
        await properties.ChooseAsync(default);

        var readout = await properties.ReadAsync(default);
        Assert.Empty(readout.Indexed);
        Assert.Equal([("Tenant", "ada")], readout.Forbidden.Select(forbidden => (forbidden.Name, forbidden.By)));
        Assert.Equal(LogPropertyState.Forbidden, properties.StandingOf("Tenant", _day, _day.AddHours(1)).State);

        Assert.True(await properties.AllowAsync("Tenant", default));
        await properties.ChooseAsync(default);

        Assert.Equal(["Tenant"], (await properties.ReadAsync(default)).Indexed.Select(property => property.Name));
    }

    [Fact]
    public async Task PinAsync_ChosenAutomatically_KeepsItAsPinned()
    {
        await using var database = await CreateAsync();
        var clock = new FakeTimeProvider(_day.AddDays(-1));
        var properties = Properties(database, clock);
        await SearchAsync(database, clock, "Elapsed>2000");
        clock.Advance(TimeSpan.FromDays(1));
        await SearchAsync(database, clock, "Elapsed>2000");
        await properties.ChooseAsync(default);

        Assert.Equal(
            LogPropertyChange.Added,
            await properties.PinAsync("Elapsed", LogPropertyKind.Number, "ada", default));
        Assert.Equal(
            LogPropertyChange.Exists,
            await properties.PinAsync("Elapsed", LogPropertyKind.Number, "ada", default));

        var pinned = Assert.Single((await properties.ReadAsync(default)).Indexed);
        Assert.Equal((true, "ada", (string?)null), (pinned.Pinned, pinned.AddedBy, pinned.Reason));
        Assert.True(await properties.UnpinAsync("Elapsed", default));
        Assert.False(await properties.UnpinAsync("Elapsed", default));
    }

    [Fact]
    public async Task StandingOf_EachState_SaysWhereThePropertyStands()
    {
        await using var database = await CreateAsync();
        var clock = new FakeTimeProvider(_day);
        var properties = Properties(database, clock, budget: 2);
        await properties.PinAsync("Pinned", LogPropertyKind.Number, "ada", default);
        await SearchAsync(database, clock, "Once>5");
        await properties.ChooseAsync(default);

        // Pinned and built on the newest day only; another day of the range has no index yet.
        await properties.BuildNextAsync(default);

        var building = properties.StandingOf("Pinned", _day, _day.AddHours(1));
        Assert.Equal((LogPropertyState.Building, 1, 4), (building.State, building.DaysIndexed, building.Days));

        while (await properties.BuildNextAsync(default))
        {
        }

        var once = properties.StandingOf("Once", _day, _day.AddHours(1));
        Assert.Equal(
            LogPropertyState.IndexedAsOtherKind,
            properties.StandingOf("Pinned", _day, _day.AddHours(1)).State);
        Assert.Equal((LogPropertyState.NotYet, 1), (once.State, once.DaysUsed));

        // With a second pin the budget of 2 is full, so a property refused three times waits.
        await properties.PinAsync("Second", LogPropertyKind.Text, "ada", default);
        await SearchAsync(database, clock, refused: true, "Busy>5", "Busy>6", "Busy>7");
        await properties.ChooseAsync(default);

        Assert.Equal(LogPropertyState.NextInLine, properties.StandingOf("Busy", _day, _day.AddHours(1)).State);

        var off = Properties(database, clock, budget: 0);
        await off.ChooseAsync(default);

        Assert.Equal(LogPropertyState.Off, off.StandingOf("Busy", _day, _day.AddHours(1)).State);
    }

    [Fact]
    public async Task ChooseAsync_UsesOlderThan30Days_AreDeleted()
    {
        await using var database = await CreateAsync();
        var clock = new FakeTimeProvider(_day.AddDays(-31));
        var properties = Properties(database, clock);
        await SearchAsync(database, clock, "Elapsed>2000");
        clock.Advance(TimeSpan.FromDays(31));
        await SearchAsync(database, clock, "Tenant:ac*");

        await properties.ChooseAsync(default);

        await using var command = database.CreateCommand("SELECT string_agg(name, ',') FROM storage.log_property_use");
        Assert.Equal("Tenant", await command.ExecuteScalarAsync());
    }

    /// <summary>Runs queries as the planner reports them, and writes their uses.</summary>
    private static Task SearchAsync(NpgsqlDataSource database, TimeProvider clock, params string[] queries) =>
        SearchAsync(database, clock, refused: false, queries);

    private static async Task SearchAsync(
        NpgsqlDataSource database,
        TimeProvider clock,
        bool refused,
        params string[] queries)
    {
        var counter = new LogPropertyUseCounter(database, clock);

        foreach (var query in queries)
        {
            counter.Record(LogQueryParser.Parse(query).Root!, 1_000, refused);
        }

        await counter.FlushAsync(default);
    }

    private static LogIndexedProperties Properties(NpgsqlDataSource database, TimeProvider clock, int budget = 5) =>
        new(
            database,
            clock,
            new TestOptionsMonitor<StorageOptions>(new StorageOptions { IndexedLogProperties = budget }),
            NullLogger<LogIndexedProperties>.Instance);

    private async Task<NpgsqlDataSource> CreateAsync()
    {
        var database = await postgres.CreateMigratedDatabaseAsync(new StorageMigrations());
        var partitions = new LogPartitions(database, TimeProvider.System, NullLogger<LogPartitions>.Instance);
        await partitions.EnsureAsync(_day, default);

        return database;
    }
}
