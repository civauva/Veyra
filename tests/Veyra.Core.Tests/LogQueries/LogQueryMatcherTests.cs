using Veyra.Core.LogQueries;
using Veyra.Core.Telemetry;

namespace Veyra.Core.Tests.LogQueries;

/// <summary>
/// A parsed query matched against a record in memory (ADR 0060), with the meaning the stored search gives it: Live
/// and the rules rely on the two agreeing.
/// </summary>
public class LogQueryMatcherTests
{
    [Theory]
    [InlineData("deadlock", "A deadlock in orders", true)]
    [InlineData("DEADLOCK", "a deadlock", true)]
    [InlineData("deadlock", "a dead lock", false)]
    [InlineData("time-out", "time out here", true)]
    [InlineData("\"timed out\"", "the call timed out", true)]
    [InlineData("\"timed out\"", "out, timed", false)]
    [InlineData("time*", "a timeout", true)]
    [InlineData("*out", "a timeout", true)]
    [InlineData("*out", "outbound", false)]
    [InlineData("deadlock OR timeout", "a timeout", true)]
    [InlineData("deadlock OR timeout", "all fine", false)]
    [InlineData("NOT deadlock", "all fine", true)]
    [InlineData("NOT deadlock", "a deadlock", false)]
    [InlineData("-deadlock orders", "orders shipped", true)]
    [InlineData("(deadlock OR timeout) orders", "orders timeout", true)]
    [InlineData("(deadlock OR timeout) orders", "billing timeout", false)]
    public void Matches_Words(string query, string body, bool expected)
    {
        Assert.Equal(expected, Matcher(query).Matches(Record(body)));
    }

    [Theory]
    [InlineData("service:orders", true)]
    [InlineData("service:Orders", false)]
    [InlineData("service:ord*", true)]
    [InlineData("service:*ers", true)]
    [InlineData("service:o*s", true)]
    [InlineData("service:or", false)]
    [InlineData("service!=orders", false)]
    [InlineData("service!=billing", true)]
    [InlineData("service in [billing, orders]", true)]
    [InlineData("service in [billing, payments]", false)]
    [InlineData("env:production", true)]
    [InlineData("host:web-1", true)]
    [InlineData("host:web-*", true)]
    [InlineData("host!=web-1", false)]
    public void Matches_Fields(string query, bool expected)
    {
        Assert.Equal(expected, Matcher(query).Matches(Record("x", service: "orders", host: "web-1")));
    }

    [Fact]
    public void Matches_MissingEnvironmentOrHost_MatchesOnlyTheirNegation()
    {
        var record = Record("x", environment: null, host: null);

        Assert.False(Matcher("env:production").Matches(record));
        Assert.False(Matcher("host:*").Matches(record));
        Assert.True(Matcher("env!=production").Matches(record));
        Assert.True(Matcher("NOT host:web-1").Matches(record));
    }

    [Theory]
    [InlineData("level:warning", true)]
    [InlineData("level:error", false)]
    [InlineData("level>=info", true)]
    [InlineData("level>info", true)]
    [InlineData("level>warn", false)]
    [InlineData("level<error", true)]
    [InlineData("level<=warn", true)]
    [InlineData("level<warn", false)]
    [InlineData("level!=warn", false)]
    [InlineData("level in [error, warn]", true)]
    [InlineData("level:error OR level:warning", true)]
    public void Matches_Levels(string query, bool expected)
    {
        Assert.Equal(expected, Matcher(query).Matches(Record("x", severity: LogSeverity.Warning)));
    }

    [Theory]
    [InlineData("Tenant:acme", true)]
    [InlineData("Tenant=acme", true)]
    [InlineData("Tenant:ACME", false)]
    [InlineData("Tenant:ac*", true)]
    [InlineData("Tenant!=acme", false)]
    [InlineData("Tenant!=globex", true)]
    [InlineData("Missing!=x", true)]
    [InlineData("Tenant in [globex, acme]", true)]
    [InlineData("has:Tenant", true)]
    [InlineData("has:Missing", false)]
    [InlineData("NOT has:Missing", true)]
    [InlineData("Elapsed>2000", true)]
    [InlineData("Elapsed>2840", false)]
    [InlineData("Elapsed>=2840", true)]
    [InlineData("Elapsed<10000", true)]
    [InlineData("Elapsed<=2839.5", false)]
    [InlineData("Elapsed>1e3", true)]
    [InlineData("Tenant>2000", false)]
    [InlineData("Missing>1", false)]
    [InlineData("NOT Missing>1", true)]
    [InlineData("Tenant>b", false)]
    [InlineData("Tenant>aaa", true)]
    [InlineData("Tenant<=acme", true)]
    public void Matches_Properties(string query, bool expected)
    {
        var record = Record("x", attributes: new Dictionary<string, string>
        {
            ["Tenant"] = "acme",
            ["Elapsed"] = "2840",
        });

        Assert.Equal(expected, Matcher(query).Matches(record));
    }

    [Theory]
    [InlineData("trace:4BF92F3577B34DA6A3CE929D0E0E4736", true)]
    [InlineData("trace:00000000000000000000000000000000", false)]
    [InlineData("trace in [00000000000000000000000000000000, 4BF92F3577B34DA6A3CE929D0E0E4736]", true)]
    [InlineData("span:00f067aa0ba902b7", true)]
    [InlineData("stack:\"orders.cs:line 42\"", true)]
    [InlineData("stack:\"billing.cs\"", false)]
    public void Matches_TraceSpanAndStack(string query, bool expected)
    {
        var record = Record("x", attributes: new Dictionary<string, string>
        {
            ["exception.stacktrace"] = "at Orders.Place() in Orders.cs:line 42",
        }) with
        {
            TraceId = "4bf92f3577b34da6a3ce929d0e0e4736",
            SpanId = "00f067aa0ba902b7",
        };

        Assert.Equal(expected, Matcher(query).Matches(record));
    }

    [Fact]
    public void NeedsWords_OnlyWhenATermReadsTheMessage()
    {
        Assert.True(Matcher("service:a OR deadlock").NeedsWords);
        Assert.False(Matcher("service:a OR Tenant>2").NeedsWords);
    }

    [Fact]
    public void Matches_GivenWords_UsesThem()
    {
        var words = MessageWords.Of("a deadlock");

        Assert.True(Matcher("deadlock").Matches(Record("unrelated"), words));
    }

    [Theory]
    [InlineData("a*c", "abc", true)]
    [InlineData("a*c", "ac", true)]
    [InlineData("a*c", "abd", false)]
    [InlineData("*", "", true)]
    [InlineData("a%_", "a%_", true)]
    [InlineData("a%_", "abc", false)]
    [InlineData("**b", "ab", true)]
    public void Pattern_MatchesTheWholeValue(string pattern, string value, bool expected)
    {
        Assert.Equal(expected, LogQueryPattern.IsMatch(pattern, value));
    }

    [Theory]
    [InlineData("pay*", "pay%")]
    [InlineData("a%b_c\\d*", "a\\%b\\_c\\\\d%")]
    public void Pattern_ToLike_EscapesWhatLikeReads(string pattern, string like)
    {
        Assert.Equal(like, LogQueryPattern.ToLike(pattern));
    }

    [Theory]
    [InlineData("2000", true)]
    [InlineData("-2.5", true)]
    [InlineData("+3", true)]
    [InlineData(".5", true)]
    [InlineData("1e3", true)]
    [InlineData("1E-3", true)]
    [InlineData("1.", true)]
    [InlineData("1,5", false)]
    [InlineData("0x10", false)]
    [InlineData("NaN", false)]
    [InlineData("Infinity", false)]
    [InlineData(" 1", false)]
    [InlineData("", false)]
    public void Numbers_AreReadAsTheDatabaseReadsThem(string text, bool number)
    {
        Assert.Equal(number, LogQueryNumbers.TryParse(text, out _));
    }

    private static LogQueryMatcher Matcher(string query)
    {
        var parse = LogQueryParser.Parse(query);
        Assert.Null(parse.Error);

        return LogQueryMatcher.Compile(parse.Root!);
    }

    [Fact]
    public void Matches_TypeTerms_CompareTheLinesTemplateType()
    {
        var paid = LogTemplate.Of("Order {OrderId} paid");
        var declined = LogTemplate.Of("Card declined for {OrderId}");
        var hex = LogTemplate.Hex(paid.Type);
        var line = Record("Order 7 paid") with { Template = paid };
        var other = Record("Card declined for 7") with { Template = declined };
        var plain = Record("Started");

        Assert.True(Matcher($"type:{hex}").Matches(line));
        Assert.True(Matcher($"type:{hex.ToUpperInvariant()}").Matches(line));
        Assert.False(Matcher($"type:{hex}").Matches(other));
        Assert.False(Matcher($"type:{hex}").Matches(plain));
        Assert.True(Matcher($"type in [{hex}, {LogTemplate.Hex(declined.Type)}]").Matches(other));
        Assert.True(Matcher($"type!={hex}").Matches(plain));
    }

    [Fact]
    public void Parse_TypeThatIsNotOne_SaysWhatATypeIs()
    {
        var parse = LogQueryParser.Parse("type:order*");

        Assert.Equal("an event type", parse.Error!.Expected);
        Assert.Equal(5, parse.Error.Position);
    }

    private static LogRecord Record(
        string body,
        LogSeverity severity = LogSeverity.Information,
        string service = "orders",
        string? environment = "production",
        string? host = "web-1",
        IReadOnlyDictionary<string, string>? attributes = null) =>
        new(
            DateTimeOffset.UnixEpoch,
            DateTimeOffset.UnixEpoch,
            severity,
            null,
            body,
            service,
            environment,
            null,
            null,
            attributes ?? new Dictionary<string, string>(),
            new Dictionary<string, string>(),
            HostName: host);
}
