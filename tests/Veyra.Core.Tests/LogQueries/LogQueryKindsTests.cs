using Veyra.Core.LogQueries;

namespace Veyra.Core.Tests.LogQueries;

/// <summary>
/// Each term is found through an index or checked on the records the indexes found (ADR 0060, section 3), which bounds
/// how many records a query steps over.
/// </summary>
public class LogQueryKindsTests
{
    private static readonly IReadOnlyDictionary<string, LogPropertyKind> _indexed =
        new Dictionary<string, LogPropertyKind>(StringComparer.Ordinal)
        {
            ["Elapsed"] = LogPropertyKind.Number,
            ["Tenant"] = LogPropertyKind.Text,
        };

    [Theory]
    [InlineData("deadlock")]
    [InlineData("\"timed out\"")]
    [InlineData("service:orders")]
    [InlineData("service in [orders, billing]")]
    [InlineData("env:production")]
    [InlineData("host:web-1")]
    [InlineData("level>=warn")]
    [InlineData("level<error")]
    [InlineData("trace:4bf92f3577b34da6a3ce929d0e0e4736")]
    [InlineData("stack:PspClient.cs")]
    [InlineData("Tenant:acme")]
    [InlineData("Tenant in [acme, globex]")]
    [InlineData("has:Tenant")]
    [InlineData("deadlock OR service:orders")]
    public void HasChecked_IndexedTerms_IsFalse(string text)
    {
        Assert.False(LogQueryKinds.HasChecked(Root(text)));
    }

    [Theory]
    [InlineData("NOT deadlock")]
    [InlineData("service!=orders")]
    [InlineData("time*")]
    [InlineData("service:ord*")]
    [InlineData("Elapsed>2000")]
    [InlineData("Tenant:ac*")]
    [InlineData("deadlock OR Elapsed>2000")]
    public void HasChecked_CheckedTerms_IsTrue(string text)
    {
        Assert.True(LogQueryKinds.HasChecked(Root(text)));
    }

    [Theory]
    [InlineData("Elapsed>2000")]
    [InlineData("Elapsed<=2.5 Tenant:acme")]
    [InlineData("Tenant:ac*")]
    [InlineData("Tenant>=m")]
    [InlineData("Tenant in [acme, globex]")]
    public void HasChecked_WhatAnIndexedPropertyServes_IsFalse(string text)
    {
        Assert.False(LogQueryKinds.HasChecked(Root(text), _indexed));
    }

    [Theory]
    [InlineData("Duration>2000")]
    [InlineData("Elapsed:20*")]
    [InlineData("Elapsed>slow")]
    [InlineData("Tenant>5")]
    [InlineData("Tenant:*cme")]
    [InlineData("Tenant!=acme")]
    public void HasChecked_WhatAnIndexedPropertyCannotServe_IsTrue(string text)
    {
        Assert.True(LogQueryKinds.HasChecked(Root(text), _indexed));
    }

    [Fact]
    public void CheckedProperties_IndexedProperty_IsLeftOut()
    {
        var keys = LogQueryKinds.CheckedProperties(Root("Elapsed>5 Duration>5 Tenant:ac*"), _indexed);

        Assert.Equal(["Duration"], keys);
    }

    [Theory]
    [InlineData("service:orders NOT deadlock", "service:orders")]
    [InlineData("service:orders Elapsed>5 level:error", "service:orders level:error")]
    [InlineData("(deadlock OR timeout) -host:web-1", "deadlock OR timeout")]
    [InlineData("(deadlock OR Elapsed>5) service:orders", "service:orders")]
    [InlineData("(deadlock Elapsed>5) OR (timeout service:billing)", "deadlock OR (timeout service:billing)")]
    public void IndexedPart_DropsWhatIsChecked(string text, string expected)
    {
        var part = LogQueryKinds.IndexedPart(Root(text));

        Assert.Equal(Describe(Root(expected)), Describe(part!));
    }

    [Theory]
    [InlineData("NOT deadlock")]
    [InlineData("Elapsed>5")]
    [InlineData("deadlock OR Elapsed>5")]
    public void IndexedPart_NothingIndexed_IsNull(string text)
    {
        Assert.Null(LogQueryKinds.IndexedPart(Root(text)));
    }

    [Fact]
    public void CheckedProperties_ComparisonsAndWildcards_NameTheirKeysOnce()
    {
        var keys = LogQueryKinds.CheckedProperties(Root("Elapsed>5 OR Elapsed<1 Tenant:ac* Tenant:acme has:Code"));

        Assert.Equal(["Elapsed", "Tenant"], keys);
    }

    private static LogQueryNode Root(string text)
    {
        var parse = LogQueryParser.Parse(text);

        Assert.Null(parse.Error);

        return parse.Root!;
    }

    // The tree's shape without positions, which differ between the two texts.
    private static string Describe(LogQueryNode node) => node switch
    {
        LogQueryAnd and => "AND(" + string.Join(", ", and.Operands.Select(Describe)) + ")",
        LogQueryOr or => "OR(" + string.Join(", ", or.Operands.Select(Describe)) + ")",
        LogQueryNot not => "NOT(" + Describe(not.Operand) + ")",
        LogQueryTerm term => $"{term.Field}:{term.Key}{term.Op}{term.Value}",
        _ => "?",
    };
}
