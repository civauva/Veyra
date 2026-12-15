using Veyra.Query.Overview;
using Veyra.Query.Things.Api;

namespace Veyra.Query.Tests.Overview;

/// <summary>
/// What needs you on the Simple Overview (ADR 0082): Inventory's Simple list, critical, warning, and silent things
/// worst first, and how many of each kind are fine.
/// </summary>
public class OverviewNeedsYouTests
{
    [Fact]
    public void Of_EveryThing_KeepsCriticalWarningAndSilentInTheListsOrder()
    {
        var every = Every(
            Item("service", "checkout", "Critical"),
            Item("host", "web-02", "Warning"),
            Item("database", "SQL-01", "Ok", silent: true),
            Item("service", "orders", "Ok"),
            Item("host", "web-01", "Ok"),
            Item("check", "Shop", "Ok"));

        var needs = OverviewNeedsYou.Of(every, rows: 8);

        Assert.Equal(["checkout", "web-02", "SQL-01"], needs.Items.Select(item => item.Label));
        Assert.Equal(3, needs.Total);
    }

    [Fact]
    public void Of_MoreThanTheRows_ShowsTheWorstAndCountsThemAll()
    {
        var every = Every(
            Item("service", "a", "Critical"),
            Item("service", "b", "Critical"),
            Item("host", "c", "Warning"));

        var needs = OverviewNeedsYou.Of(every, rows: 2);

        Assert.Equal(["a", "b"], needs.Items.Select(item => item.Label));
        Assert.Equal(3, needs.Total);
    }

    [Fact]
    public void Of_FineThings_AreCountedPerKindAndNullWhereTheKindIsClosed()
    {
        var every = Every(
            Item("service", "checkout", "Warning"),
            Item("service", "orders", "Ok"),
            Item("service", "payments", "Ok"),
            Item("host", "web-01", "Ok"),
            Item("database", "SQL-01", "Ok")) with
        {
            Counts = new ThingCountsResponse(3, 1, 1, 0, null, null),
        };

        var needs = OverviewNeedsYou.Of(every, rows: 8);

        Assert.Equal(new ThingCountsResponse(2, 1, 1, 0, null, null), needs.Fine);
    }

    [Fact]
    public void Of_NothingWrong_ListsNothingAndCountsEveryThingFine()
    {
        var every = Every(Item("service", "orders", "Ok"), Item("host", "web-01", "Ok"));

        var needs = OverviewNeedsYou.Of(every, rows: 8);

        Assert.Empty(needs.Items);
        Assert.Equal(0, needs.Total);
        Assert.Equal((1, 1), (needs.Fine.Services, needs.Fine.Hosts));
    }

    private static ThingListResponse Every(params ThingListItemResponse[] items) => new(
        new ThingCountsResponse(
            items.Count(item => item.Kind == "service"),
            items.Count(item => item.Kind == "database"),
            items.Count(item => item.Kind == "host"),
            items.Count(item => item.Kind == "container"),
            items.Count(item => item.Kind == "job"),
            items.Count(item => item.Kind == "check")),
        items.Length,
        items,
        null);

    private static ThingListItemResponse Item(string kind, string label, string health, bool silent = false) => new(
        $"{kind}::{label}",
        kind,
        label,
        label,
        null,
        null,
        health,
        silent,
        health == "Critical" ? 1 : 0,
        health == "Warning" ? 1 : 0,
        health == "Ok" ? null : "error-rate",
        health == "Ok" ? null : "now",
        null);
}
