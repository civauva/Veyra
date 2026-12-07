using Veyra.Core.LogQueries;
using Veyra.Storage.Logs;

namespace Veyra.Storage.Tests.Logs;

/// <summary>
/// Which way a condition is searched (ADR 0060): words walk the hours, and an <c>OR</c> of words and other terms is
/// searched branch by branch, so PostgreSQL never splits every record's message into words to find a rare one.
/// </summary>
public class LogConditionSqlTests
{
    [Theory]
    [InlineData("declined", true)]
    [InlineData("declined OR refunded", true)]
    [InlineData("declined service:orders", true)]
    [InlineData("declined NOT host:web-1", true)]
    [InlineData("declined OR service:orders", false)]
    [InlineData("decl*", false)]
    [InlineData("NOT declined", false)]
    [InlineData("Tenant:acme", false)]
    public void WalksHours_IndexedPartFoundByItsWords_Walks(string text, bool expected)
    {
        Assert.Equal(expected, LogConditionSql.WalksHours(Root(text)));
    }

    [Fact]
    public void Branches_OrOfWordsAndOtherTerms_SplitsIt()
    {
        var branches = LogConditionSql.Branches(Root("declined OR service:orders"))!;

        Assert.Equal(["Text:declined", "Service:orders"], branches.Select(Describe));
    }

    [Fact]
    public void Branches_OrAndedWithTheRest_KeepsTheRestInEachBranch()
    {
        var branches = LogConditionSql.Branches(Root("NOT host:web-1 (declined OR Tenant:acme)"))!;

        Assert.Equal(2, branches.Count);
        Assert.All(branches, branch => Assert.IsType<LogQueryNot>(Assert.IsType<LogQueryAnd>(branch).Operands[0]));
    }

    [Theory]
    [InlineData("declined OR refunded")]
    [InlineData("service:orders OR service:billing")]
    [InlineData("declined OR Elapsed>5")]
    [InlineData("declined service:orders")]
    [InlineData("NOT (declined OR service:orders)")]
    public void Branches_OneStatementServesIt_IsNull(string text)
    {
        Assert.Null(LogConditionSql.Branches(Root(text)));
    }

    private static LogQueryNode Root(string text) => LogQueryParser.Parse(text).Root!;

    private static string Describe(LogQueryNode node) =>
        node is LogQueryTerm term ? $"{term.Field}:{term.Value}" : node.GetType().Name;
}
