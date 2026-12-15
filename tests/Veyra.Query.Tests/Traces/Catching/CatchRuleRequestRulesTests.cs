using Veyra.Query.Traces.Catching;

namespace Veyra.Query.Tests.Traces.Catching;

/// <summary>A catch rule asked for is checked before it is made (ADR 0086).</summary>
public class CatchRuleRequestRulesTests
{
    [Fact]
    public void Problem_TraceMe_IsFine()
    {
        Assert.Null(CatchRuleRequestRules.Problem(Request() with { OnlyMine = true }));
    }

    [Theory]
    [InlineData(null, "production", "service")]
    [InlineData("shop-web", " ", "environment")]
    public void Problem_MissingApp_SaysWhichPart(string? service, string? environment, string named)
    {
        var problem = CatchRuleRequestRules.Problem(Request() with { Service = service, Environment = environment });

        Assert.Contains(named, problem, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(1441)]
    public void Problem_MinutesOutOfRange_SaysTheRange(int minutes)
    {
        Assert.Contains(
            "1,440",
            CatchRuleRequestRules.Problem(Request() with { Minutes = minutes }),
            StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(1001)]
    public void Problem_CountOutOfRange_SaysTheRange(int traces)
    {
        Assert.Contains(
            "1,000",
            CatchRuleRequestRules.Problem(Request() with { MaxTraces = traces }),
            StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(600_001)]
    public void Problem_ThresholdOutOfRange_SaysTheRange(int milliseconds)
    {
        Assert.Contains(
            "600,000",
            CatchRuleRequestRules.Problem(Request() with { SlowerThanMs = milliseconds }),
            StringComparison.Ordinal);
    }

    [Fact]
    public void Problem_LongActionName_IsRefused()
    {
        Assert.NotNull(CatchRuleRequestRules.Problem(Request() with { Action = new string('a', 201) }));
    }

    private static CatchRuleRequest Request() =>
        new("shop-web", "production", "Save order", null, false, null, false, 20, 60);
}
