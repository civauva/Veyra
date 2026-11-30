using Veyra.Query.Queries;
using Veyra.Query.Queries.Advice;
using Veyra.Query.Queries.Api;

namespace Veyra.Query.Tests.Queries;

/// <summary>
/// The tuning advisor's rules for one statement (ADR 0044): each plan problem and figure becomes advice with why, what
/// to do, a script where one applies, and the statement's share of the server's time.
/// </summary>
public class StatementAdvisorTests
{
    private static readonly KnownIndex _customerIndex = new(
        "Shop",
        "dbo.Orders",
        "IX_Orders_Customer",
        ["CustomerId"],
        ["CreatedAt"],
        Clustered: false,
        Unique: false);

    [Fact]
    public void Advise_KeyLookupAfterAKnownIndex_ExtendsThatIndexWithTheFetchedColumns()
    {
        var advice = Advise(Plans.Lookup, known: [_customerIndex]);

        var lookup = Assert.Single(advice, one => one.Kind == "key-lookup");
        Assert.Equal("caution", lookup.Severity);
        Assert.Equal(
            "USE [Shop];\n-- Rebuilds IX_Orders_Customer with the columns the statements read; it takes more space and "
            + "slows writes to the table a little.\nCREATE INDEX [IX_Orders_Customer] ON [dbo].[Orders] ([CustomerId]) "
            + "INCLUDE ([CreatedAt], [Total], [Status]) WITH (DROP_EXISTING = ON);",
            lookup.Script);
        Assert.Equal("IX_Orders_Customer", lookup.Index?.Extends);
    }

    [Fact]
    public void Advise_KeyLookupAfterAnUnknownIndex_SaysWhatToAddToIt()
    {
        var lookup = Assert.Single(Advise(Plans.Lookup), one => one.Kind == "key-lookup");

        Assert.Contains("Add INCLUDE ([Total], [Status]) to index [IX_Orders_Customer]", lookup.Script, StringComparison.Ordinal);
    }

    [Fact]
    public void Advise_LargeScan_AddsAnIndexOnThePredicatesColumns()
    {
        var scan = Assert.Single(Advise(Plans.Scan(250_000, 12)), one => one.Kind == "large-scan");

        Assert.Equal("warning", scan.Severity);
        Assert.Equal("Reads all 250,000 rows of dbo.Orders to keep about 12", scan.Title);
        Assert.Equal("USE [Shop];\nCREATE INDEX [IX_Orders_Status] ON [dbo].[Orders] ([Status]);", scan.Script);
    }

    [Fact]
    public void Advise_IndexThatAlreadyCoversTheScan_GivesNoIndexAdvice()
    {
        var covering = _customerIndex with { Name = "IX_Orders_Status", Keys = ["Status"], Includes = [] };

        Assert.DoesNotContain(Advise(Plans.Scan(250_000, 12), known: [covering]), one => one.Kind == "large-scan");
    }

    [Fact]
    public void Advise_UnseekableConditions_SayHowToRewriteEach()
    {
        var advice = Advise(Plans.Unseekable).Where(one => one.Kind == "unseekable").ToList();

        Assert.Contains(advice, one => one.Title == "ISNULL around ShippedAt keeps SQL Server from seeking"
            && one.Fix.Contains("ShippedAt IS NULL", StringComparison.Ordinal));
        Assert.Contains(advice, one => one.Title == "LIKE with a leading wildcard on Name"
            && one.Fix.Contains("full-text", StringComparison.Ordinal));
    }

    [Fact]
    public void Advise_EverythingElseInAPlan_BecomesCautionsWithAStatisticsScript()
    {
        var advice = Advise(Plans.Everything);

        Assert.Equal(
            ["costly-sort", "memory-grant", "no-statistics", "optimizer-timeout", "scalar-function"],
            advice.Select(one => one.Kind).Order(StringComparer.Ordinal));
        Assert.Equal(
            "USE [Shop];\nCREATE STATISTICS [st_Orders_Region] ON [dbo].[Orders] ([Region]);",
            advice.Single(one => one.Kind == "no-statistics").Script);
    }

    [Fact]
    public void Advise_MissingIndex_UsesThePlansColumnsInsteadOfTheRowsFinding()
    {
        var finding = new PlanWarningResponse("missing-index", "warning", "Missing index", "", "", "CREATE INDEX x");

        var advice = Advise(Plans.Missing, findings: [finding]);

        var missing = Assert.Single(advice, one => one.Kind == "missing-index");
        Assert.Equal(
            "USE [Shop];\nCREATE INDEX [IX_Orders_CustomerId_CreatedAt] ON [dbo].[Orders] ([CustomerId], [CreatedAt]) "
            + "INCLUDE ([Total]);",
            missing.Script);
        Assert.Equal("warning", missing.Severity);
    }

    [Fact]
    public void Advise_StatementThatWaitsAndReadsMuch_SaysSoAndCarriesItsShare()
    {
        var statement = Statement(seconds: 40, cpu: 5, runs: 10, reads: 200_000);

        var advice = StatementAdvisor.Advise(statement, [], PlanFacts.None, serverSeconds: 160, []);

        Assert.Equal(["waiting", "heavy-reads"], advice.Select(one => one.Kind));
        Assert.Equal("Waits 88% of its time", advice[0].Title);
        Assert.Equal("Reads 156 MB a run", advice[1].Title);
        Assert.All(advice, one => Assert.Equal(0.25, one.Share));
    }

    [Fact]
    public void Advise_Warnings_ComeBeforeCautions()
    {
        var finding = new PlanWarningResponse("spill", "caution", "Spills to tempdb", "", "", null);

        var advice = Advise(Plans.Scan(250_000, 12), findings: [finding]);

        Assert.Equal(["large-scan", "spill"], advice.Select(one => one.Kind));
    }

    [Fact]
    public void Advise_NothingWrong_IsNoAdvice()
    {
        Assert.Empty(StatementAdvisor.Advise(Statement(), [], PlanFacts.None, 100, []));
    }

    private static IReadOnlyList<AdviceResponse> Advise(
        string plan,
        IReadOnlyList<PlanWarningResponse>? findings = null,
        IReadOnlyList<KnownIndex>? known = null) =>
        StatementAdvisor.Advise(Statement(), findings ?? [], PlanFactsReader.Read(plan), 100, known ?? []);

    private static Statement Statement(double seconds = 2, double cpu = 2, long runs = 100, long reads = 1_000) =>
        new("0xABC", "Shop", "SELECT 1", false, seconds, cpu, runs, reads, [], []);
}
