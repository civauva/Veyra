using Veyra.Query.Queries.Advice;

namespace Veyra.Query.Tests.Queries;

/// <summary>
/// What the tuning advisor reads from a plan (ADR 0044), from hand-written showplan XML in SQL Server's own shape.
/// </summary>
public class PlanFactsReaderTests
{
    [Fact]
    public void Read_KeyLookup_NamesItsTableTheIndexSoughtAndTheColumnsFetched()
    {
        var facts = PlanFactsReader.Read(Plans.Lookup);

        var lookup = Assert.Single(facts.Lookups);
        Assert.Equal("dbo.Orders", lookup.Table.Display);
        Assert.Equal("Shop", lookup.Table.Database);
        Assert.Equal("IX_Orders_Customer", lookup.SoughtIndex);
        Assert.Equal(["Total", "Status"], lookup.Columns);
        Assert.Equal(500, lookup.Rows);
    }

    [Fact]
    public void Read_ScanOfALargeTableForFewRows_NamesThePredicatesColumns()
    {
        var facts = PlanFactsReader.Read(Plans.Scan(tableRows: 250_000, rowsKept: 12));

        var scan = Assert.Single(facts.Scans);
        Assert.Equal("dbo.Orders", scan.Table.Display);
        Assert.Equal(250_000, scan.TableRows);
        Assert.Equal(["Status"], scan.Columns);
        Assert.Contains("Status", scan.Predicate, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(5_000, 12)]
    [InlineData(250_000, 100_000)]
    public void Read_ScanOfASmallTableOrForManyRows_IsNoFact(double tableRows, double rowsKept)
    {
        Assert.Empty(PlanFactsReader.Read(Plans.Scan(tableRows, rowsKept)).Scans);
    }

    [Fact]
    public void Read_FunctionAroundAColumnAndALeadingWildcard_AreUnseekable()
    {
        var facts = PlanFactsReader.Read(Plans.Unseekable);

        Assert.Equal(
            ["isnull ShippedAt", "like Name"],
            facts.Unseekable.Select(one => $"{one.Function} {one.Column}").Order(StringComparer.Ordinal));
    }

    [Fact]
    public void Read_ScalarFunctionCostlySortNoStatisticsTimeoutAndGrant_AreAllFound()
    {
        var facts = PlanFactsReader.Read(Plans.Everything);

        Assert.Equal(["dbo.fnTax"], facts.Functions);
        var sort = Assert.Single(facts.Sorts);
        Assert.Equal(0.5, sort.Share, 3);
        Assert.Equal(["CreatedAt"], sort.Columns);
        Assert.Equal("Region", Assert.Single(facts.NoStatistics).Column);
        Assert.True(facts.OptimizerTimeout);
        Assert.True(facts.MemoryGrant);
    }

    [Fact]
    public void Read_MissingIndex_GivesEqualityKeysFirstThenTheOthersAndTheIncludes()
    {
        var missing = Assert.Single(PlanFactsReader.Read(Plans.Missing).Missing);

        Assert.Equal("dbo.Orders", missing.Table.Display);
        Assert.Equal(["CustomerId", "CreatedAt"], missing.Keys);
        Assert.Equal(["Total"], missing.Includes);
        Assert.Equal(87.5, missing.Impact);
    }

    [Theory]
    [InlineData("")]
    [InlineData("not xml")]
    public void Read_NoPlan_IsNone(string xml)
    {
        Assert.Same(PlanFacts.None, PlanFactsReader.Read(xml));
    }
}
