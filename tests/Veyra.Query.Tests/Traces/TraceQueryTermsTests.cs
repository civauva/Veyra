using Veyra.Core.LogQueries;
using Veyra.Core.Traces;
using Veyra.Query.Logs;
using Veyra.Query.Traces;

namespace Veyra.Query.Tests.Traces;

/// <summary>
/// Explore's query narrows the trace list as it narrows the logs (ADR 0058): the same terms become the trace query's
/// filters, ANDed with those given as parameters.
/// </summary>
public class TraceQueryTermsTests
{
    private static readonly DateTimeOffset _now = new(2026, 12, 3, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Apply_NoTerms_KeepsTheQuery()
    {
        var given = Given() with { Services = ["orders"] };

        Assert.Same(given, Apply(given, ""));
    }

    [Fact]
    public void Apply_SharedTerms_BecomeTheirFilters()
    {
        var query = Apply(
            Given(),
            "service:orders env:production host:web-1 trace:4BF92F3577B34DA6A3CE929D0E0E4736 customer.id:88412 "
                + "\"POST /orders\" checkout");

        Assert.Equal(["orders"], query.Services);
        Assert.Equal(["production"], query.Environments);
        Assert.Equal(["web-1"], query.Hosts);
        Assert.Equal("4bf92f3577b34da6a3ce929d0e0e4736", query.TraceId);
        Assert.Equal([new KeyValuePair<string, string>("customer.id", "88412")], query.SpanAttributes);
        Assert.Null(query.Attributes);
        Assert.Equal(["POST /orders", "checkout"], query.Words);
        Assert.False(TraceQueryTerms.MatchesNothing(query));
    }

    [Fact]
    public void Apply_ServiceInBoth_KeepsOnlyServicesBothAllow()
    {
        var query = Apply(Given() with { Services = ["orders", "payments"] }, "service:payments service:billing");

        Assert.Equal(["payments"], query.Services);
        Assert.False(TraceQueryTerms.MatchesNothing(query));
    }

    [Theory]
    [InlineData("service:billing")]
    [InlineData("trace:aaaa0000aaaa0000aaaa0000aaaa0000 trace:bbbb0000bbbb0000bbbb0000bbbb0000")]
    [InlineData("env:staging")]
    public void Apply_TermsThatExcludeEachOtherOrTheParameters_MatchNothing(string text)
    {
        var given = Given() with { Services = ["orders"], Environments = ["production"] };

        Assert.True(TraceQueryTerms.MatchesNothing(Apply(given, text)));
    }

    [Fact]
    public void Apply_AttributeTerms_MatchAnySpanOfTheTraceButTheRouteKeepsToTheRoot()
    {
        var query = Apply(
            Given() with { Attributes = new Dictionary<string, string> { ["tenant"] = "a" } },
            "db.query.summary:\"SELECT orders\" server.address:db-01 http.route:/orders/{id}");

        // A statement and a host a request called are on its child spans; the route names the request itself.
        Assert.Equal(
            [
                new KeyValuePair<string, string>("db.query.summary", "SELECT orders"),
                new KeyValuePair<string, string>("server.address", "db-01"),
            ],
            query.SpanAttributes);
        Assert.Equal("/orders/{id}", query.Attributes!["http.route"]);
        Assert.Equal("a", query.Attributes["tenant"]);
    }

    [Fact]
    public void Apply_OneKeyWithTwoValues_KeepsBothForSpansThatMayDiffer()
    {
        var query = Apply(Given(), "tenant:a tenant:b");

        Assert.Equal(2, query.SpanAttributes!.Count);
        Assert.False(TraceQueryTerms.MatchesNothing(query));
    }

    [Theory]
    [InlineData("http.route:/a http.route:/b")]
    public void Apply_TwoRoutes_MatchNothing(string text)
    {
        Assert.True(TraceQueryTerms.MatchesNothing(Apply(Given(), text)));
    }

    [Fact]
    public void Apply_NameParameterAndWords_KeepBoth()
    {
        var query = Apply(Given() with { Name = "orders" }, "POST");

        Assert.Equal("orders", query.Name);
        Assert.Equal(["POST"], query.Words);
    }

    private static TraceQuery Given() => new(_now.AddHours(-1), _now);

    private static TraceQuery Apply(TraceQuery given, string text)
    {
        var parse = LogQueryParser.Parse(text);

        Assert.Null(parse.Error);

        return TraceQueryTerms.Apply(given, parse.Terms);
    }
}
