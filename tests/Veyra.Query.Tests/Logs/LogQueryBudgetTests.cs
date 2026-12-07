using Veyra.Core.LogQueries;
using Veyra.Core.Telemetry;
using Veyra.Query.Logs;

namespace Veyra.Query.Tests.Logs;

/// <summary>
/// A query whose checked terms would step over more records than <c>Query.MaxCheckedRecords</c> is refused with hints
/// on how to narrow it (ADR 0060, section 3), never run slowly. Its hints say what Veyra will do about each property
/// the query compares (ADR 0063).
/// </summary>
public class LogQueryBudgetTests
{
    private static readonly DateTimeOffset _now = new(2026, 11, 26, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Check_WithinTheLimit_RefusesNothing()
    {
        Assert.Null(LogQueryBudget.Check(Query("NOT deadlock"), new LogQueryCost(150_000, true, []), 150_000));
    }

    [Fact]
    public void Check_ExactCostOverTheLimit_SaysHowManyHoursFit()
    {
        // 60,000 candidates an hour, newest first: two hours fit in 150,000, three do not.
        var cost = new LogQueryCost(24 * 60_000, true, Enumerable.Repeat(60_000L, 24).ToList());

        var refusal = LogQueryBudget.Check(Query("NOT deadlock"), cost, 150_000)!;

        Assert.Equal(TimeSpan.FromHours(2), refusal.Range);
        Assert.Contains("Narrow the range to the last 2 hours.", refusal.Hints);
        Assert.Contains("1,440,000", refusal.Title, StringComparison.Ordinal);
        Assert.Contains("150,000", refusal.Title, StringComparison.Ordinal);
    }

    [Fact]
    public void Check_NewestHourAloneOverTheLimit_GivesMinutes()
    {
        var cost = new LogQueryCost(900_000, true, [600_000L, 300_000L]);

        var refusal = LogQueryBudget.Check(Query("NOT deadlock") with { From = _now.AddHours(-2) }, cost, 150_000)!;

        Assert.Equal(TimeSpan.FromMinutes(15), refusal.Range);
        Assert.Contains("Narrow the range to the last 15 minutes.", refusal.Hints);
    }

    [Fact]
    public void Check_EstimatedCost_ScalesTheRangeAndSaysAbout()
    {
        var refusal = LogQueryBudget.Check(Query("NOT deadlock"), new LogQueryCost(1_200_000, false, []), 150_000)!;

        Assert.Equal(TimeSpan.FromHours(3), refusal.Range);
        Assert.Contains("about 1,200,000", refusal.Title, StringComparison.Ordinal);
    }

    [Fact]
    public void Check_NoServiceAndCheckedProperties_HintsAtBoth()
    {
        var refusal = LogQueryBudget.Check(
            Query("Elapsed>2000 OR Tenant:ac*"),
            new LogQueryCost(1_000_000, false, []),
            150_000)!;

        Assert.Contains("Add a service, such as service:orders.", refusal.Hints);
        Assert.Contains(
            "Veyra indexes Elapsed and Tenant once queries ask for them on 2 days of a week, "
            + "or 3 are refused in one day.",
            refusal.Hints);
    }

    [Fact]
    public void Check_PropertyIndexedOnTheRange_IsNotHinted()
    {
        var indexed = new Dictionary<string, LogPropertyKind>(StringComparer.Ordinal)
        {
            ["Tenant"] = LogPropertyKind.Text,
        };

        var refusal = LogQueryBudget.Check(
            Query("Elapsed>2000 OR Tenant:ac*") with { IndexedProperties = indexed },
            new LogQueryCost(1_000_000, false, []),
            150_000)!;

        Assert.Contains(
            "Veyra indexes Elapsed once queries ask for it on 2 days of a week, or 3 are refused in one day.",
            refusal.Hints);
    }

    /// <summary>A refused query's hint says where each checked property stands (ADR 0063, section 6).</summary>
    /// <param name="state">Where Elapsed stands.</param>
    /// <param name="expected">The hint.</param>
    [Theory]
    [InlineData(LogPropertyState.Building, "Elapsed is being indexed, newest day first: 3 of 14 days are ready.")]
    [InlineData(
        LogPropertyState.IndexedAsOtherKind,
        "Elapsed is indexed as text, so a comparison with a number is checked line by line.")]
    [InlineData(
        LogPropertyState.NextInLine,
        "Elapsed is next in line to be indexed. An Admin can pin it on Settings → Logs.")]
    [InlineData(LogPropertyState.Forbidden, "An Admin keeps Elapsed from being indexed.")]
    [InlineData(LogPropertyState.Off, "Automatic indexing is off. An Admin can pin Elapsed on Settings → Logs.")]
    public void Check_CheckedProperty_SaysWhereItStands(LogPropertyState state, string expected)
    {
        var refusal = LogQueryBudget.Check(
            Query("Elapsed>2000"),
            new LogQueryCost(1_000_000, false, []),
            150_000,
            name => new LogPropertyStanding(name, state, LogPropertyKind.Text, 3, 14, 1))!;

        Assert.Contains(expected, refusal.Hints);
    }

    [Fact]
    public void Check_ServiceGiven_DoesNotAskForOne()
    {
        var refusal = LogQueryBudget.Check(
            Query("NOT deadlock") with { Services = ["orders"] },
            new LogQueryCost(1_000_000, false, []),
            150_000)!;

        Assert.DoesNotContain(refusal.Hints, hint => hint.StartsWith("Add a service", StringComparison.Ordinal));
    }

    [Fact]
    public void Check_NotAndNotEqual_HintsToNameWhatIsWanted()
    {
        var refusal = LogQueryBudget.Check(
            Query("NOT deadlock service!=billing"),
            new LogQueryCost(1_000_000, false, []),
            150_000)!;

        Assert.Contains(
            "NOT and != test every record; name what you want instead, such as level>=warning.",
            refusal.Hints);
    }

    private static LogQuery Query(string text) =>
        new(_now.AddDays(-1), _now, null, null, null, null, 100, null) { Condition = LogQueryParser.Parse(text).Root };
}
