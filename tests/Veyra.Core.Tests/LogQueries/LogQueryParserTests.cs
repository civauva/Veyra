using Veyra.Core.LogQueries;

namespace Veyra.Core.Tests.LogQueries;

/// <summary>
/// The query language of the log bar (ADR 0024, ADR 0060): terms, their places in the text, the tree of AND, OR, and
/// NOT over them, and its errors.
/// </summary>
public class LogQueryParserTests
{
    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public void Parse_Empty_HasNoTerms(string? text)
    {
        var parse = LogQueryParser.Parse(text);

        Assert.Null(parse.Error);
        Assert.Empty(parse.Terms);
        Assert.Null(parse.Root);
        Assert.True(parse.IsPlain);
    }

    [Fact]
    public void Parse_ScreenshotQuery_GivesEachTermWithItsPlace()
    {
        const string text = "service:CustomerSync AND level>=warning \"timed out\"";

        var parse = LogQueryParser.Parse(text);

        Assert.Null(parse.Error);
        Assert.Equal(
            [
                new LogQueryTerm(LogQueryField.Service, ":", "CustomerSync", 0, 20),
                new LogQueryTerm(LogQueryField.Level, ">=", "warning", 25, 39),
                new LogQueryTerm(LogQueryField.Text, null, "timed out", 40, 51),
            ],
            parse.Terms);
        Assert.Equal("\"timed out\"", text[40..51]);
        Assert.True(parse.IsPlain);
    }

    [Fact]
    public void Parse_Stack_IsAStackTerm()
    {
        var parse = LogQueryParser.Parse("service:api stack:\"SettingsController.cs:line 161\"");

        Assert.Null(parse.Error);
        Assert.Equal(
            new LogQueryTerm(LogQueryField.Stack, ":", "SettingsController.cs:line 161", 12, 50),
            parse.Terms[1]);
    }

    [Fact]
    public void Parse_SpacesAndAnd_JoinTermsAlike()
    {
        var spaced = LogQueryParser.Parse("deadlock  orders");
        var joined = LogQueryParser.Parse("deadlock AND orders");

        Assert.Equal(["deadlock", "orders"], spaced.Terms.Select(term => term.Value));
        Assert.Equal(["deadlock", "orders"], joined.Terms.Select(term => term.Value));
        Assert.Equal((10, 16), (spaced.Terms[1].Start, spaced.Terms[1].End));
        Assert.Equal((13, 19), (joined.Terms[1].Start, joined.Terms[1].End));
        Assert.IsType<LogQueryAnd>(joined.Root);
    }

    [Fact]
    public void Parse_BareWords_AreTextTerms()
    {
        var parse = LogQueryParser.Parse("payment declined");

        Assert.All(parse.Terms, term => Assert.Equal(LogQueryField.Text, term.Field));
        Assert.Equal([(0, 7), (8, 16)], parse.Terms.Select(term => (term.Start, term.End)));
    }

    [Theory]
    [InlineData("salt and pepper")]
    [InlineData("salt or pepper")]
    [InlineData("salt not pepper")]
    public void Parse_LowerCaseKeywords_AreWords(string text)
    {
        var parse = LogQueryParser.Parse(text);

        Assert.Equal(3, parse.Terms.Count);
        Assert.True(parse.IsPlain);
    }

    [Fact]
    public void Parse_QuotedValue_KeepsItsSpaces()
    {
        var parse = LogQueryParser.Parse("service:\"Orders API\" env:production");

        Assert.Equal(
            [
                new LogQueryTerm(LogQueryField.Service, ":", "Orders API", 0, 20),
                new LogQueryTerm(LogQueryField.Environment, ":", "production", 21, 35),
            ],
            parse.Terms);
    }

    [Fact]
    public void Parse_EscapedQuotes_AreKeptInThePhrase()
    {
        var parse = LogQueryParser.Parse("\"say \\\"hi\\\" \\\\ now\"");

        Assert.Equal("say \"hi\" \\ now", Assert.Single(parse.Terms).Value);
    }

    [Theory]
    [InlineData("service:a", nameof(LogQueryField.Service))]
    [InlineData("SERVICE:a", nameof(LogQueryField.Service))]
    [InlineData("env:a", nameof(LogQueryField.Environment))]
    [InlineData("environment:a", nameof(LogQueryField.Environment))]
    [InlineData("host:a", nameof(LogQueryField.Host))]
    [InlineData("level:error", nameof(LogQueryField.Level))]
    [InlineData("trace:4bf92f3577b34da6a3ce929d0e0e4736", nameof(LogQueryField.Trace))]
    [InlineData("span:00f067aa0ba902b7", nameof(LogQueryField.Span))]
    public void Parse_KnownField_HasItsField(string text, string field)
    {
        var term = Assert.Single(LogQueryParser.Parse(text).Terms);

        Assert.Equal(Enum.Parse<LogQueryField>(field), term.Field);
        Assert.Equal(":", term.Op);
        Assert.Null(term.Key);
    }

    [Fact]
    public void Parse_OtherKey_IsAnAttributeWithItsKey()
    {
        var parse = LogQueryParser.Parse("http.route:/pay url:http://shop:8080/cart");

        Assert.Equal(
            [
                new LogQueryTerm(LogQueryField.Attribute, ":", "/pay", 0, 15, "http.route"),
                new LogQueryTerm(LogQueryField.Attribute, ":", "http://shop:8080/cart", 16, 41, "url"),
            ],
            parse.Terms);
    }

    [Theory]
    [InlineData("level>=Warning")]
    [InlineData("level>=warn")]
    [InlineData("level:info")]
    [InlineData("level:FATAL")]
    [InlineData("level>error")]
    [InlineData("level<=info")]
    [InlineData("level<warn")]
    [InlineData("level!=debug")]
    public void Parse_Levels_AcceptNamesAndShortNamesInAnyCase(string text)
    {
        var parse = LogQueryParser.Parse(text);

        Assert.Null(parse.Error);
        Assert.Single(parse.Terms);
    }

    [Fact]
    public void Parse_Or_JoinsItsSides()
    {
        var parse = LogQueryParser.Parse("deadlock OR timeout");

        var or = Assert.IsType<LogQueryOr>(parse.Root);
        Assert.Equal(2, or.Operands.Count);
        Assert.Equal((0, 19), (or.Start, or.End));
        Assert.All(parse.Terms, term => Assert.True(term.Alternative));
        Assert.False(parse.IsPlain);
    }

    [Fact]
    public void Parse_AndBindsTighterThanOr()
    {
        var parse = LogQueryParser.Parse("a b OR c");

        var or = Assert.IsType<LogQueryOr>(parse.Root);
        var and = Assert.IsType<LogQueryAnd>(or.Operands[0]);
        Assert.Equal(["a", "b"], and.Operands.Cast<LogQueryTerm>().Select(term => term.Value));
        Assert.Equal("c", Assert.IsType<LogQueryTerm>(or.Operands[1]).Value);
    }

    [Fact]
    public void Parse_NotBindsTighterThanAnd()
    {
        var parse = LogQueryParser.Parse("NOT a b");

        var and = Assert.IsType<LogQueryAnd>(parse.Root);
        var not = Assert.IsType<LogQueryNot>(and.Operands[0]);
        Assert.Equal("a", Assert.IsType<LogQueryTerm>(not.Operand).Value);
        Assert.True(parse.Terms[0].Negated);
        Assert.False(parse.Terms[1].Negated);
    }

    [Fact]
    public void Parse_Brackets_OverridePrecedence()
    {
        var parse = LogQueryParser.Parse("service:billing AND (level>=error OR Elapsed>2000)");

        var and = Assert.IsType<LogQueryAnd>(parse.Root);
        var or = Assert.IsType<LogQueryOr>(and.Operands[1]);
        Assert.Equal((20, 50), (or.Start, or.End));
        Assert.False(parse.Terms[0].Alternative);
        Assert.True(parse.Terms[1].Alternative);
        Assert.Equal(
            new LogQueryTerm(LogQueryField.Attribute, ">", "2000", 37, 49, "Elapsed") { Alternative = true },
            parse.Terms[2]);
    }

    [Fact]
    public void Parse_Minus_IsNot()
    {
        var parse = LogQueryParser.Parse("-service:health deadlock");

        var and = Assert.IsType<LogQueryAnd>(parse.Root);
        Assert.IsType<LogQueryNot>(and.Operands[0]);
        Assert.True(parse.Terms[0].Negated);
        Assert.Equal((1, 15), (parse.Terms[0].Start, parse.Terms[0].End));
    }

    [Fact]
    public void Parse_DoubleNot_IsNotNegated()
    {
        var parse = LogQueryParser.Parse("NOT NOT deadlock");

        Assert.False(Assert.Single(parse.Terms).Negated);
    }

    [Fact]
    public void Parse_NotEqual_IsItsOwnOperator()
    {
        var term = Assert.Single(LogQueryParser.Parse("service!=health").Terms);

        Assert.Equal((LogQueryField.Service, "!=", "health"), (term.Field, term.Op, term.Value));
    }

    [Fact]
    public void Parse_Equals_IsTheSameAsColon()
    {
        var term = Assert.Single(LogQueryParser.Parse("Tenant=acme").Terms);

        Assert.Equal((LogQueryField.Attribute, ":", "acme", "Tenant"), (term.Field, term.Op, term.Value, term.Key));
    }

    [Theory]
    [InlineData("Elapsed>2000", ">")]
    [InlineData("Elapsed>=2000", ">=")]
    [InlineData("Elapsed<2000", "<")]
    [InlineData("Elapsed<=2000", "<=")]
    public void Parse_Comparisons_OnProperties(string text, string op)
    {
        var term = Assert.Single(LogQueryParser.Parse(text).Terms);

        Assert.Equal((LogQueryField.Attribute, op, "2000", "Elapsed"), (term.Field, term.Op, term.Value, term.Key));
        Assert.False(LogQueryParser.Parse(text).IsPlain);
    }

    [Fact]
    public void Parse_In_ListsItsValues()
    {
        var parse = LogQueryParser.Parse("Tenant in [acme, \"globex corp\",initech] deadlock");

        var term = parse.Terms[0];
        Assert.Equal((LogQueryField.Attribute, "in", "Tenant"), (term.Field, term.Op, term.Key));
        Assert.Equal(["acme", "globex corp", "initech"], term.Values);
        Assert.Equal((0, 39), (term.Start, term.End));
        Assert.Equal("deadlock", parse.Terms[1].Value);
    }

    [Fact]
    public void Parse_InWithoutAList_IsAWord()
    {
        var parse = LogQueryParser.Parse("error in payment");

        Assert.Equal(["error", "in", "payment"], parse.Terms.Select(term => term.Value));
        Assert.True(parse.IsPlain);
    }

    [Fact]
    public void Parse_LevelIn_ChecksEachLevel()
    {
        Assert.Null(LogQueryParser.Parse("level in [error, fatal]").Error);
        Assert.Equal("a level", LogQueryParser.Parse("level in [error, loud]").Error!.Expected);
    }

    [Fact]
    public void Parse_Has_NamesAProperty()
    {
        var term = Assert.Single(LogQueryParser.Parse("has:CustomerId").Terms);

        Assert.Equal((LogQueryField.Attribute, "has", "CustomerId"), (term.Field, term.Op, term.Key));
    }

    [Theory]
    [InlineData("service:pay*", LogQueryField.Service)]
    [InlineData("RequestPath:/health*", LogQueryField.Attribute)]
    [InlineData("time*", LogQueryField.Text)]
    [InlineData("*out*", LogQueryField.Text)]
    public void Parse_Star_InABareValue_IsAWildcard(string text, LogQueryField field)
    {
        var parse = LogQueryParser.Parse(text);
        var term = Assert.Single(parse.Terms);

        Assert.Equal(field, term.Field);
        Assert.True(term.Wildcard);
        Assert.False(parse.IsPlain);
    }

    [Fact]
    public void Parse_Star_InAQuotedValue_IsAStar()
    {
        var term = Assert.Single(LogQueryParser.Parse("service:\"pay*\"").Terms);

        Assert.False(term.Wildcard);
    }

    [Fact]
    public void Parse_ClosingBracket_OutsideBrackets_IsPartOfAWord()
    {
        var parse = LogQueryParser.Parse("Charge(card)");

        Assert.Equal("Charge(card)", Assert.Single(parse.Terms).Value);
    }

    [Fact]
    public void Parse_Plain_SaysWhenEveryTermIsANDedAsBefore()
    {
        Assert.True(LogQueryParser.Parse("service:a service:b level>=warn deadlock \"timed out\" Tenant:acme").IsPlain);
        Assert.False(LogQueryParser.Parse("NOT deadlock").IsPlain);
        Assert.False(LogQueryParser.Parse("service:a OR service:b").IsPlain);
        Assert.False(LogQueryParser.Parse("level:error OR level:fatal").IsPlain);
        Assert.False(LogQueryParser.Parse("Tenant in [a, b]").IsPlain);
        Assert.False(LogQueryParser.Parse("has:Tenant").IsPlain);
        Assert.False(LogQueryParser.Parse("level>error").IsPlain);
    }

    [Theory]
    [InlineData("time:5m", 0, "a term without time")]
    [InlineData("errors time:\"last hour\"", 7, "a term without time")]
    [InlineData("service:", 8, "a value")]
    [InlineData("service: orders", 8, "a value")]
    [InlineData("level>=", 7, "a value")]
    [InlineData("\"timed out", 10, "a closing quote")]
    [InlineData("service:\"Orders", 15, "a closing quote")]
    [InlineData("\"\"", 1, "text between the quotes")]
    [InlineData("AND deadlock", 0, "a term")]
    [InlineData("deadlock AND", 12, "a term")]
    [InlineData("deadlock AND  AND orders", 14, "a term")]
    [InlineData("deadlock OR", 11, "a term")]
    [InlineData("OR deadlock", 0, "a term")]
    [InlineData("level>=error OR OR Elapsed", 16, "a term")]
    [InlineData("NOT", 3, "a term")]
    [InlineData("-", 1, "a term")]
    [InlineData("(deadlock", 9, "a closing bracket")]
    [InlineData("()", 1, "a term")]
    [InlineData("(a OR b))", 8, "a term")]
    [InlineData(":orders", 0, "a field name")]
    [InlineData("host>=web-1", 4, "level or a property")]
    [InlineData("service<a", 7, "level or a property")]
    [InlineData("level:loud", 6, "a level")]
    [InlineData("level>=\"very bad\"", 7, "a level")]
    [InlineData("service:\"a\"b", 11, "a space")]
    [InlineData("dead\"lock\"", 4, "a space")]
    [InlineData("Tenant in [acme", 15, "]")]
    [InlineData("Tenant in []", 11, "a value")]
    [InlineData("has:", 4, "a property")]
    [InlineData("has:service", 4, "a property")]
    [InlineData("level:err*", 6, "a level")]
    [InlineData("trace:4bf*", 6, "a value without *")]
    public void Parse_Broken_SaysWhereAndWhatWasExpected(string text, int position, string expected)
    {
        var parse = LogQueryParser.Parse(text);

        Assert.Empty(parse.Terms);
        Assert.Null(parse.Root);
        Assert.NotNull(parse.Error);
        Assert.Equal((position, expected), (parse.Error.Position, parse.Error.Expected));
        Assert.False(string.IsNullOrWhiteSpace(parse.Error.Message));
    }

    [Fact]
    public void Parse_Time_SaysTheTimeComesFromTheRange()
    {
        var parse = LogQueryParser.Parse("time:5m");

        Assert.Contains("range", parse.Error!.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void Parse_LongerThanTheLimit_IsRefusedAtTheLimit()
    {
        var parse = LogQueryParser.Parse(new string('a', LogQueryParser.MaxLength + 1));

        Assert.Equal(LogQueryParser.MaxLength, parse.Error!.Position);
    }

    [Fact]
    public void Parse_MoreTermsThanTheLimit_IsRefusedAtTheFirstOneTooMany()
    {
        var text = string.Join(' ', Enumerable.Range(0, LogQueryParser.MaxTerms + 1).Select(index => $"w{index}"));

        var parse = LogQueryParser.Parse(text);

        Assert.Equal("fewer terms", parse.Error!.Expected);
    }

    [Fact]
    public void Parse_BracketsDeeperThanTheLimit_AreRefused()
    {
        var text = new string('(', LogQueryParser.MaxDepth + 1) + "a" + new string(')', LogQueryParser.MaxDepth + 1);

        var parse = LogQueryParser.Parse(text);

        Assert.Equal((LogQueryParser.MaxDepth, "fewer brackets"), (parse.Error!.Position, parse.Error.Expected));
    }

    [Fact]
    public void Parse_CountByAProperty_KeepsTheTermsAndGivesTheStage()
    {
        const string text = "deadlock | count by Tenant";

        var parse = LogQueryParser.Parse(text);

        Assert.Null(parse.Error);
        Assert.Equal([new LogQueryTerm(LogQueryField.Text, null, "deadlock", 0, 8)], parse.Terms);
        Assert.NotNull(parse.Stage);
        Assert.Equal([new LogQueryStageField(LogQueryField.Attribute, "Tenant", 20, 26)], parse.Stage.GroupBy);
        Assert.Null(parse.Stage.Measure);
        Assert.Equal((9, 26), (parse.Stage.Start, parse.Stage.End));
    }

    [Fact]
    public void Parse_CountWithoutTerms_CountsEveryLine()
    {
        var parse = LogQueryParser.Parse("| count by service");

        Assert.Null(parse.Error);
        Assert.Null(parse.Root);
        Assert.Empty(parse.Terms);
        Assert.Equal([new LogQueryStageField(LogQueryField.Service, "service", 11, 18)], parse.Stage!.GroupBy);
    }

    [Fact]
    public void Parse_TwoFieldsAndAMeasure_GivesThemInOrder()
    {
        var parse = LogQueryParser.Parse("level>=error | count by env, host, P95 of Elapsed");

        Assert.Null(parse.Error);
        Assert.Equal(
            [
                new LogQueryStageField(LogQueryField.Environment, "env", 24, 27),
                new LogQueryStageField(LogQueryField.Host, "host", 29, 33),
            ],
            parse.Stage!.GroupBy);
        Assert.Equal(
            new LogQueryMeasure(
                LogQueryMeasureKind.P95,
                new LogQueryStageField(LogQueryField.Attribute, "Elapsed", 42, 49),
                35,
                49),
            parse.Stage.Measure);
    }

    [Theory]
    [InlineData("service:api | avg of Elapsed", LogQueryMeasureKind.Avg)]
    [InlineData("service:api | max of Elapsed", LogQueryMeasureKind.Max)]
    [InlineData("service:api | p50 of Elapsed", LogQueryMeasureKind.P50)]
    [InlineData("service:api | count of Elapsed", LogQueryMeasureKind.Count)]
    public void Parse_MeasureAlone_HasNoGroups(string text, LogQueryMeasureKind kind)
    {
        var parse = LogQueryParser.Parse(text);

        Assert.Null(parse.Error);
        Assert.Empty(parse.Stage!.GroupBy);
        Assert.Equal(kind, parse.Stage.Measure!.Kind);
        Assert.Equal("Elapsed", parse.Stage.Measure.Field.Name);
    }

    [Fact]
    public void Parse_PlainQuery_HasNoStage()
    {
        Assert.Null(LogQueryParser.Parse("service:api level>=error").Stage);
    }

    [Theory]
    [InlineData("deadlock |", 10, "count by or a measure")]
    [InlineData("deadlock | count Tenant", 17, "by")]
    [InlineData("deadlock | count by", 19, "a field")]
    [InlineData("deadlock | count by trace", 20, "a field to count by")]
    [InlineData("deadlock | count by Tenant,", 27, "a field")]
    [InlineData("deadlock | count by a, b, c", 26, "at most two fields")]
    [InlineData("deadlock | p95 Elapsed", 15, "of")]
    [InlineData("deadlock | p95 of service", 18, "a property")]
    [InlineData("deadlock | count by Tenant | count by host", 27, "the end of the query")]
    [InlineData("(deadlock | count by Tenant)", 10, "a term")]
    [InlineData("deadlock | sum of Elapsed", 11, "count by or a measure")]
    public void Parse_BrokenStage_SaysWhereAndWhatWasExpected(string text, int position, string expected)
    {
        var parse = LogQueryParser.Parse(text);

        Assert.NotNull(parse.Error);
        Assert.Equal((position, expected), (parse.Error.Position, parse.Error.Expected));
        Assert.Null(parse.Stage);
    }
}
