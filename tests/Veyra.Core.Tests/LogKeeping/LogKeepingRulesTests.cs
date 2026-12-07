using Veyra.Core.LogKeeping;

namespace Veyra.Core.Tests.LogKeeping;

public sealed class LogKeepingRulesTests
{
    [Fact]
    public void DropProblem_ValidRules_IsNull()
    {
        var rules = new[]
        {
            new LogDropRule(Guid.NewGuid(), "level:debug AND service:chatty", true),
            new LogDropRule(Guid.NewGuid(), "service:health-probe", false),
        };

        Assert.Null(LogKeepingRules.DropProblem(rules));
    }

    [Theory]
    [InlineData("", "Drop rule 1 has no query")]
    [InlineData("level:loud", "Drop rule 1 does not parse")]
    public void DropProblem_BadQuery_NamesTheRule(string query, string expected)
    {
        var problem = LogKeepingRules.DropProblem([new LogDropRule(Guid.NewGuid(), query, true)]);

        Assert.StartsWith(expected, problem);
    }

    [Fact]
    public void DropProblem_MoreThanFifty_IsRefused()
    {
        var rules = Enumerable.Range(0, 51).Select(_ => new LogDropRule(Guid.NewGuid(), "service:a", true)).ToList();

        Assert.Contains("At most 50", LogKeepingRules.DropProblem(rules));
    }

    [Fact]
    public void DropProblem_SameRuleTwice_IsRefused()
    {
        var id = Guid.NewGuid();

        Assert.Contains(
            "twice",
            LogKeepingRules.DropProblem([new LogDropRule(id, "service:a", true), new LogDropRule(id, "service:b", true)]));
    }

    [Theory]
    [InlineData(14)]
    [InlineData(401)]
    public void KeepProblem_DaysOutsideTheRange_IsRefused(int days)
    {
        var problem = LogKeepingRules.KeepProblem([new LogKeepRule(Guid.NewGuid(), "level>=error", days)]);

        Assert.Contains("from 15 to 400 days", problem);
    }

    [Fact]
    public void KeepProblem_ValidRules_IsNull()
    {
        var rules = new[]
        {
            new LogKeepRule(Guid.NewGuid(), "level>=error", 90),
            new LogKeepRule(Guid.NewGuid(), "service:billing", 30),
        };

        Assert.Null(LogKeepingRules.KeepProblem(rules));
    }
}
