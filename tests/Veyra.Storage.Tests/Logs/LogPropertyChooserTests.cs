using Veyra.Core.LogQueries;
using Veyra.Storage.Logs;

namespace Veyra.Storage.Tests.Logs;

/// <summary>
/// Veyra chooses the indexed properties from the queries people run (ADR 0063): a property qualifies when it is
/// searched on two of the last seven days or refused three times in a day, the budget bounds how many are indexed,
/// pinned ones count first, and those unused for 30 days are dropped.
/// </summary>
public class LogPropertyChooserTests
{
    private static readonly DateTimeOffset _now = new(2026, 12, 6, 15, 0, 0, TimeSpan.Zero);
    private static readonly DateOnly _today = new(2026, 12, 6);

    [Fact]
    public void Choose_SearchedOnTwoDays_AddsItWithItsReason()
    {
        var demand = Demand(Use(0, "Elapsed", LogPropertyKind.Number, 3), Use(2, "Elapsed", LogPropertyKind.Number, 1));

        var choices = LogPropertyChooser.Choose([], demand, Forbidden(), 5, _now, null);

        var added = Assert.Single(choices.Added);
        Assert.Equal(
            ("Elapsed", LogPropertyKind.Number, "Searched on 2 of the last 7 days, in 4 queries.", (string?)null),
            (added.Name, added.Kind, added.Reason, added.Replaces));
        Assert.Empty(choices.Dropped);
    }

    [Fact]
    public void Choose_SearchedOnOneDay_AddsNothing()
    {
        var demand = Demand(Use(0, "Elapsed", LogPropertyKind.Number, 40));

        var choices = LogPropertyChooser.Choose([], demand, Forbidden(), 5, _now, null);

        Assert.Empty(choices.Added);
        Assert.Empty(choices.NextInLine);
    }

    [Fact]
    public void Choose_RefusedThreeTimesInADay_AddsItTheSameHour()
    {
        var demand = Demand(Use(0, "http.route", LogPropertyKind.Text, 3, refusals: 3));

        var choices = LogPropertyChooser.Choose([], demand, Forbidden(), 5, _now, null);

        var added = Assert.Single(choices.Added);
        Assert.Equal(("http.route", "Refused 3 times in one day."), (added.Name, added.Reason));
    }

    [Fact]
    public void Choose_Forbidden_NeverAddsItAndDropsItsAutomaticIndex()
    {
        var demand = Demand(
            Use(0, "user.email", LogPropertyKind.Text, 5),
            Use(1, "user.email", LogPropertyKind.Text, 5),
            Use(0, "Tenant", LogPropertyKind.Text, 5),
            Use(1, "Tenant", LogPropertyKind.Text, 5));
        LogPropertyChosen[] chosen = [Automatic("Tenant", LogPropertyKind.Text, daysAgo: 3)];

        var choices = LogPropertyChooser.Choose(chosen, demand, Forbidden("user.email", "Tenant"), 5, _now, null);

        Assert.Empty(choices.Added);
        Assert.Equal([("Tenant", "An Admin forbade it.")], choices.Dropped.Select(drop => (drop.Name, drop.Reason)));
    }

    [Fact]
    public void Choose_BudgetFull_LeavesTheRestNextInLineBestFirst()
    {
        var demand = Demand(
            Use(0, "a", LogPropertyKind.Text, 9),
            Use(1, "a", LogPropertyKind.Text, 9),
            Use(0, "b", LogPropertyKind.Text, 1),
            Use(1, "b", LogPropertyKind.Text, 1),
            Use(0, "c", LogPropertyKind.Text, 1),
            Use(1, "c", LogPropertyKind.Text, 1),
            Use(2, "c", LogPropertyKind.Text, 1));

        var choices = LogPropertyChooser.Choose([], demand, Forbidden(), 1, _now, null);

        Assert.Equal(["c"], choices.Added.Select(added => added.Name));
        Assert.Equal(["a", "b"], choices.NextInLine.Select(next => next.Name));
    }

    [Fact]
    public void Choose_PinnedProperties_CountFirstInTheBudget()
    {
        var demand = Demand(
            Use(0, "a", LogPropertyKind.Text, 2),
            Use(1, "a", LogPropertyKind.Text, 2),
            Use(0, "b", LogPropertyKind.Text, 1),
            Use(1, "b", LogPropertyKind.Text, 1));
        LogPropertyChosen[] chosen = [Pinned("Tenant"), Pinned("Region")];

        var choices = LogPropertyChooser.Choose(chosen, demand, Forbidden(), 3, _now, null);

        Assert.Equal(["a"], choices.Added.Select(added => added.Name));
    }

    [Fact]
    public void Choose_UnusedFor30Days_DropsAnAutomaticPropertyButKeepsAPinnedOne()
    {
        var demand = Demand(Use(30, "Elapsed", LogPropertyKind.Number, 9), Use(30, "Tenant", LogPropertyKind.Text, 9));
        LogPropertyChosen[] chosen = [Automatic("Elapsed", LogPropertyKind.Number, daysAgo: 40), Pinned("Tenant")];

        var choices = LogPropertyChooser.Choose(chosen, demand, Forbidden(), 5, _now, null);

        Assert.Equal(
            [("Elapsed", "Not searched for 30 days.")],
            choices.Dropped.Select(drop => (drop.Name, drop.Reason)));
    }

    [Fact]
    public void Choose_AddedRecentlyAndNotSearchedSince_IsKept()
    {
        LogPropertyChosen[] chosen = [Automatic("Elapsed", LogPropertyKind.Number, daysAgo: 3)];

        var choices = LogPropertyChooser.Choose(chosen, [], Forbidden(), 5, _now, null);

        Assert.Empty(choices.Dropped);
    }

    [Fact]
    public void Choose_BudgetLowered_DropsTheWeakestAutomaticProperty()
    {
        var demand = Demand(
            Use(0, "strong", LogPropertyKind.Text, 9),
            Use(1, "strong", LogPropertyKind.Text, 9),
            Use(0, "weak", LogPropertyKind.Text, 1));
        LogPropertyChosen[] chosen =
        [
            Automatic("weak", LogPropertyKind.Text, daysAgo: 5),
            Automatic("strong", LogPropertyKind.Text, daysAgo: 5),
        ];

        var choices = LogPropertyChooser.Choose(chosen, demand, Forbidden(), 1, _now, null);

        Assert.Equal(
            [("weak", "Over the budget of 1 indexed property.")],
            choices.Dropped.Select(drop => (drop.Name, drop.Reason)));
    }

    [Fact]
    public void Choose_BudgetZero_DropsEveryAutomaticProperty()
    {
        LogPropertyChosen[] chosen = [Automatic("Elapsed", LogPropertyKind.Number, daysAgo: 5), Pinned("Tenant")];

        var choices = LogPropertyChooser.Choose(chosen, [], Forbidden(), 0, _now, null);

        Assert.Equal(
            [("Elapsed", "Automatic indexing is off.")],
            choices.Dropped.Select(drop => (drop.Name, drop.Reason)));
    }

    [Fact]
    public void Choose_CandidateWithTwiceTheQueries_ReplacesTheWeakest()
    {
        var demand = Demand(
            Use(0, "old", LogPropertyKind.Text, 2),
            Use(1, "old", LogPropertyKind.Text, 2),
            Use(0, "new", LogPropertyKind.Text, 4),
            Use(1, "new", LogPropertyKind.Text, 4));
        LogPropertyChosen[] chosen = [Automatic("old", LogPropertyKind.Text, daysAgo: 5)];

        var choices = LogPropertyChooser.Choose(chosen, demand, Forbidden(), 1, _now, _now.AddDays(-2));

        var added = Assert.Single(choices.Added);
        Assert.Equal(("new", "old"), (added.Name, added.Replaces));
        Assert.Equal(
            [("old", "Replaced by new, searched more.")],
            choices.Dropped.Select(drop => (drop.Name, drop.Reason)));
    }

    [Theory]
    [InlineData(3, 4, 0, 5, 25)] // fewer than twice the queries
    [InlineData(20, 1, 3, 5, 25)] // fewer days, though refused enough to qualify
    [InlineData(8, 4, 0, 5, 10)] // a replacement within the day
    [InlineData(8, 4, 0, 0, 25)] // the weakest was added within the day
    public void Choose_CandidateNotClearlyStronger_ReplacesNothing(
        int queriesPerDay,
        int days,
        int refusals,
        int weakestAddedDaysAgo,
        int lastReplacementHoursAgo)
    {
        var uses = Enumerable.Range(0, days)
            .Select(day => Use(day, "new", LogPropertyKind.Text, queriesPerDay, refusals));
        var demand = Demand([.. uses, Use(0, "old", LogPropertyKind.Text, 4), Use(1, "old", LogPropertyKind.Text, 4)]);
        LogPropertyChosen[] chosen = [Automatic("old", LogPropertyKind.Text, daysAgo: weakestAddedDaysAgo)];

        var choices = LogPropertyChooser.Choose(
            chosen,
            demand,
            Forbidden(),
            1,
            _now,
            _now.AddHours(-lastReplacementHoursAgo));

        Assert.Empty(choices.Added);
        Assert.Empty(choices.Dropped);
    }

    [Fact]
    public void Demand_BothKinds_TakesTheKindUsedMost()
    {
        var demand = Demand(
            Use(0, "Elapsed", LogPropertyKind.Number, 5),
            Use(1, "Elapsed", LogPropertyKind.Text, 2));

        var elapsed = Assert.Single(demand);
        Assert.Equal((LogPropertyKind.Number, 2, 7L), (elapsed.Kind, elapsed.DaysUsed, elapsed.Queries));
    }

    [Fact]
    public void Demand_UsesOlderThanAWeek_CountOnlyForTheLastUse()
    {
        var demand = Demand(
            Use(8, "Elapsed", LogPropertyKind.Number, 5),
            Use(12, "Elapsed", LogPropertyKind.Number, 5));

        var elapsed = Assert.Single(demand);
        Assert.Equal((0, 0L, _today.AddDays(-8)), (elapsed.DaysUsed, elapsed.Queries, elapsed.LastUsed));
        Assert.False(elapsed.Qualifies);
    }

    private static LogPropertyUseRow Use(
        int daysAgo,
        string name,
        LogPropertyKind kind,
        int queries,
        int refusals = 0) =>
        new(_today.AddDays(-daysAgo), name, kind, queries, refusals, queries * 1_000L);

    private static IReadOnlyList<LogPropertyDemand> Demand(params LogPropertyUseRow[] uses) =>
        LogPropertyChooser.Demand(uses, _today);

    private static LogPropertyChosen Automatic(string name, LogPropertyKind kind, int daysAgo) =>
        new(name, kind, Pinned: false, _now.AddDays(-daysAgo));

    private static LogPropertyChosen Pinned(string name) =>
        new(name, LogPropertyKind.Text, Pinned: true, _now.AddDays(-60));

    private static HashSet<string> Forbidden(params string[] names) => new(names, StringComparer.Ordinal);
}
