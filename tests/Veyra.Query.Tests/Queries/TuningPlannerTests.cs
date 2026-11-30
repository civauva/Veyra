using Veyra.Query.Queries;
using Veyra.Query.Queries.Advice;
using Veyra.Query.Queries.Api;

namespace Veyra.Query.Tests.Queries;

/// <summary>
/// A server's tuning list (ADR 0044): the advice of its busiest statements merged, index advice per table and keys,
/// ranked by severity and then by the time of the statements it helps.
/// </summary>
public class TuningPlannerTests
{
    private static readonly KnownIndex _customerIndex = new(
        "Shop",
        "dbo.Orders",
        "IX_Orders_Customer",
        ["CustomerId"],
        [],
        Clustered: false,
        Unique: false);

    [Fact]
    public void Plan_LookupAndMissingIndexOnTheSameIndex_BecomeOneIndexForBothStatements()
    {
        var known = new[] { _customerIndex };
        var lookups = Advised("0x1", 30, Plans.Lookup, known);
        var missing = Advised("0x2", 10, Plans.Missing, known);

        var items = TuningPlanner.Plan([lookups, missing], 100, known, simple: false);

        var index = Assert.Single(items, item => item.Advice.Kind == "index");
        Assert.Equal("Extend IX_Orders_Customer on dbo.Orders", index.Advice.Title);
        Assert.Equal(["0x1", "0x2"], index.Statements.Select(statement => statement.QueryHash));
        Assert.Equal(40, index.Seconds);
        Assert.Equal(0.4, index.Share, 3);
        Assert.Contains(
            "CREATE INDEX [IX_Orders_Customer] ON [dbo].[Orders] ([CustomerId], [CreatedAt]) INCLUDE ([Total], [Status]) WITH (DROP_EXISTING = ON);",
            index.Advice.Script,
            StringComparison.Ordinal);
    }

    [Fact]
    public void Plan_SameRuleOnTwoStatements_IsOneItemHelpingBoth()
    {
        var first = Advised("0x1", 5, Plans.Everything, []);
        var second = Advised("0x2", 7, Plans.Everything, []);

        var items = TuningPlanner.Plan([first, second], 100, [], simple: false);

        var function = Assert.Single(items, item => item.Advice.Kind == "scalar-function");
        Assert.Equal(12, function.Seconds);
        Assert.Equal(["0x2", "0x1"], function.Statements.Select(statement => statement.QueryHash));
    }

    [Fact]
    public void Plan_Items_AreWarningsFirstThenByTimeAndSimpleKeepsFive()
    {
        var scan = Advised("0x1", 1, Plans.Scan(250_000, 12), []);
        var cautions = Advised("0x2", 90, Plans.Everything, []);

        var all = TuningPlanner.Plan([scan, cautions], 100, [], simple: false);
        var simple = TuningPlanner.Plan([scan, cautions], 100, [], simple: true);

        Assert.Equal("large-scan", all[0].Advice.Kind);
        Assert.Equal(6, all.Count);
        Assert.Equal(TuningPlanner.SimpleItems, simple.Count);
    }

    private static (Statement, string, IReadOnlyList<AdviceResponse>) Advised(
        string hash,
        double seconds,
        string plan,
        IReadOnlyList<KnownIndex> known)
    {
        var statement = new Statement(hash, "Shop", "SELECT 1", false, seconds, seconds, 10, 10, [], []);

        return (statement, $"statement {hash}", StatementAdvisor.Advise(statement, [], PlanFactsReader.Read(plan), 100, known));
    }
}
