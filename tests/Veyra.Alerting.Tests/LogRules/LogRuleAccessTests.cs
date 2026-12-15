using Veyra.Alerting.LogRules;
using Veyra.Core.Alerts;
using Veyra.Core.Security;

namespace Veyra.Alerting.Tests.LogRules;

/// <summary>
/// What a person may count with an alert rule on a log query (ADR 0047, VEY-245): a rule counts lines as they are
/// written, so its environment, its blocks, and the fields it searches must keep to what the person may read, or its
/// alert would tell them what they may not see.
/// </summary>
public class LogRuleAccessTests
{
    private static readonly HashSet<string> _staging = ["staging"];

    [Fact]
    public void Problem_EveryoneSeesEverything_None()
    {
        var problem = LogRuleAccess.Problem(Draft("\"password reset\"", environment: null), CallerAccess.Everything);

        Assert.Null(problem);
    }

    [Fact]
    public void Problem_ScopedToStagingWithoutEnvironment_NamesTheEnvironment()
    {
        var problem = LogRuleAccess.Problem(Draft("level>=error", environment: null), Scoped(_staging));

        Assert.Equal("environment", problem?.Field);
    }

    [Fact]
    public void Problem_ScopedToStagingOnProduction_NamesTheEnvironment()
    {
        var problem = LogRuleAccess.Problem(Draft("level>=error", environment: "production"), Scoped(_staging));

        Assert.Equal("environment", problem?.Field);
    }

    [Fact]
    public void Problem_ScopedToStagingOnStaging_None()
    {
        var problem = LogRuleAccess.Problem(Draft("level>=error", environment: "staging"), Scoped(_staging));

        Assert.Null(problem);
    }

    [Fact]
    public void Problem_SomeBlocksAndAQueryOnEveryService_NamesTheQuery()
    {
        var access = Scoped(_staging, blocks: new HashSet<string> { "service:staging:billing" });

        var problem = LogRuleAccess.Problem(Draft("level>=error", environment: "staging"), access);

        Assert.Equal("query", problem?.Field);
        Assert.Contains("service:billing", problem?.Message, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("service:billing AND level>=error")]
    [InlineData("level>=error AND service:billing")]
    [InlineData("service:billing")]
    public void Problem_SomeBlocksAndAQueryKeptToTheRulesService_None(string query)
    {
        var access = Scoped(_staging, blocks: new HashSet<string> { "service:staging:billing" });

        Assert.Null(LogRuleAccess.Problem(Draft(query, environment: "staging"), access));
    }

    [Theory]
    [InlineData("service:billing OR level>=error")]
    [InlineData("NOT service:billing AND level>=error")]
    [InlineData("service:bill* AND level>=error")]
    [InlineData("service:payments AND level>=error")]
    public void Problem_SomeBlocksAndAQueryThatReachesBeyondTheService_NamesTheQuery(string query)
    {
        var access = Scoped(_staging, blocks: new HashSet<string> { "service:staging:billing" });

        Assert.Equal("query", LogRuleAccess.Problem(Draft(query, environment: "staging"), access)?.Field);
    }

    [Fact]
    public void Problem_BodiesHiddenAndTextSearched_NamesTheQuery()
    {
        var access = CallerAccess.Everything with { ShowLogBodies = false };

        var problem = LogRuleAccess.Problem(Draft("\"reset token\"", environment: null), access);

        Assert.Equal(("query", SensitiveData.BodiesProblem), (problem?.Field, problem?.Message));
    }

    [Fact]
    public void Problem_DetailsHiddenAndAnAttributeFiltered_NamesTheQuery()
    {
        var access = CallerAccess.Everything with { ShowRequestDetails = false };

        var problem = LogRuleAccess.Problem(Draft("card.last4:1234", environment: null), access);

        Assert.Equal(("query", SensitiveData.DetailsProblem), (problem?.Field, problem?.Message));
    }

    [Fact]
    public void Problem_BodiesHiddenAndOnlyLevelsCounted_None()
    {
        var access = CallerAccess.Everything with { ShowLogBodies = false, ShowRequestDetails = false };

        Assert.Null(LogRuleAccess.Problem(Draft("service:billing AND level>=error", environment: null), access));
    }

    private static CallerAccess Scoped(IReadOnlySet<string> environments, IReadOnlySet<string>? blocks = null) =>
        CallerAccess.Everything with { IsAdmin = false, Environments = environments, Blocks = blocks };

    private static LogRuleDraft Draft(string query, string? environment) =>
        new(
            "Billing charges failing",
            query,
            environment,
            AlertSubject.Service("billing"),
            TimeSpan.FromMinutes(5),
            LogRuleComparison.Above,
            5,
            AlertSeverity.Critical,
            "Customers cannot pay.",
            "Check the provider.",
            true,
            []);
}
