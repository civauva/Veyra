using Veyra.Core.LogQueries;

namespace Veyra.Core.Tests.LogQueries;

/// <summary>
/// A query uses a property when an index on it would serve the term (ADR 0063, section 1): a comparison, or a wildcard
/// that does not start with one. The kind of the use is a number for a comparison with a number, and text otherwise.
/// </summary>
public class LogQueryUsesTests
{
    [Fact]
    public void Of_ComparisonsAndPrefixes_AreUsesOfTheirKind()
    {
        var uses = LogQueryUses.Of(Root("Elapsed>2000 OR Tenant:ac* Region>m"));

        Assert.Equal(
            [
                new LogPropertyUse("Elapsed", LogPropertyKind.Number),
                new LogPropertyUse("Tenant", LogPropertyKind.Text),
                new LogPropertyUse("Region", LogPropertyKind.Text),
            ],
            uses);
    }

    [Theory]
    [InlineData("Tenant:acme")]
    [InlineData("Tenant in [acme, initech]")]
    [InlineData("has:Tenant")]
    [InlineData("Tenant!=acme")]
    [InlineData("Tenant:*cme")]
    [InlineData("service:orders level>=warning timeout")]
    public void Of_TermsAnIndexWouldNotServe_AreNoUse(string query)
    {
        Assert.Empty(LogQueryUses.Of(Root(query)));
    }

    [Fact]
    public void Uses_StageByAPropertyAndAMeasure_UsesTheirPropertiesAsSearchesWould()
    {
        var stage = LogQueryParser.Parse("| count by service, Tenant, p95 of Elapsed").Stage!;

        Assert.Equal(
            [
                new LogPropertyUse("Tenant", LogPropertyKind.Text),
                new LogPropertyUse("Elapsed", LogPropertyKind.Number),
            ],
            LogQueryUses.Of(stage.Uses()!));
        Assert.Null(LogQueryParser.Parse("| count by service, level").Stage!.Uses());
    }

    [Fact]
    public void Of_SamePropertyTwice_IsOneUseOfEachKind()
    {
        var uses = LogQueryUses.Of(Root("Elapsed>5 Elapsed<9 NOT Elapsed>a"));

        Assert.Equal(
            [
                new LogPropertyUse("Elapsed", LogPropertyKind.Number),
                new LogPropertyUse("Elapsed", LogPropertyKind.Text),
            ],
            uses);
    }

    [Fact]
    public void KeyOf_SameTermsAtOtherPositions_IsTheSame()
    {
        Assert.Equal(LogQueryUses.KeyOf(Root("Elapsed>5  Tenant:a*")), LogQueryUses.KeyOf(Root("Elapsed>5 Tenant:a*")));
        Assert.NotEqual(LogQueryUses.KeyOf(Root("Elapsed>5")), LogQueryUses.KeyOf(Root("Elapsed>6")));
    }

    private static LogQueryNode Root(string text)
    {
        var parse = LogQueryParser.Parse(text);

        Assert.Null(parse.Error);

        return parse.Root!;
    }
}
