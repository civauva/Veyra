using Microsoft.Extensions.Time.Testing;
using Veyra.Core.LogQueries;
using Veyra.Storage.Logs;

namespace Veyra.Storage.Tests.Logs;

/// <summary>
/// The planner reports every query it measures, and the counter adds up each property's uses by day in memory until
/// they are written (ADR 0063, section 1). The same query asked again within a minute, as the next page or the count
/// beside the list, is one query.
/// </summary>
public class LogPropertyUseCounterTests
{
    private static readonly DateTimeOffset _now = new(2026, 12, 6, 23, 59, 30, TimeSpan.Zero);

    [Fact]
    public void Record_SameQueryTwice_CountsItOnce()
    {
        var counter = new LogPropertyUseCounter(null, new FakeTimeProvider(_now));

        counter.Record(Root("Elapsed>2000"), 500, refused: false);
        counter.Record(Root("Elapsed>2000"), 500, refused: false);

        Assert.Equal(
            [new LogPropertyUseRow(new DateOnly(2026, 12, 6), "Elapsed", LogPropertyKind.Number, 1, 0, 500)],
            counter.Drain());
    }

    [Fact]
    public void Record_SameQueryRefusedOnTheCount_CountsOneRefusal()
    {
        var counter = new LogPropertyUseCounter(null, new FakeTimeProvider(_now));

        counter.Record(Root("Tenant:ac*"), 10, refused: false);
        counter.Record(Root("Tenant:ac*"), 900_000, refused: true);
        counter.Record(Root("Tenant:ac*"), 900_000, refused: true);

        var row = Assert.Single(counter.Drain());
        Assert.Equal((1, 1), (row.Queries, row.Refusals));
    }

    [Fact]
    public void Record_OtherQueriesAndDays_AddUpByDayNameAndKind()
    {
        var clock = new FakeTimeProvider(_now);
        var counter = new LogPropertyUseCounter(null, clock);

        counter.Record(Root("Elapsed>2000"), 100, refused: false);
        counter.Record(Root("Elapsed>3000 Tenant:ac*"), 200, refused: true);
        clock.Advance(TimeSpan.FromMinutes(1));
        counter.Record(Root("Elapsed>2000"), 300, refused: false);

        Assert.Equal(
            [
                new LogPropertyUseRow(new DateOnly(2026, 12, 6), "Elapsed", LogPropertyKind.Number, 2, 1, 300),
                new LogPropertyUseRow(new DateOnly(2026, 12, 6), "Tenant", LogPropertyKind.Text, 1, 1, 200),
                new LogPropertyUseRow(new DateOnly(2026, 12, 7), "Elapsed", LogPropertyKind.Number, 1, 0, 300),
            ],
            counter.Drain().OrderBy(row => row.Day).ThenBy(row => row.Name, StringComparer.Ordinal));
    }

    [Fact]
    public void Drain_AfterwardsTheSameQuery_CountsAgain()
    {
        var counter = new LogPropertyUseCounter(null, new FakeTimeProvider(_now));

        counter.Record(Root("Elapsed>2000"), 1, refused: false);
        counter.Drain();
        counter.Record(Root("Elapsed>2000"), 1, refused: false);

        Assert.Equal(1, Assert.Single(counter.Drain()).Queries);
    }

    [Fact]
    public void Record_QueryWithoutUses_CountsNothing()
    {
        var counter = new LogPropertyUseCounter(null, new FakeTimeProvider(_now));

        counter.Record(Root("service:orders Tenant:acme"), 0, refused: false);

        Assert.Empty(counter.Drain());
    }

    private static LogQueryNode Root(string text) => LogQueryParser.Parse(text).Root!;
}
