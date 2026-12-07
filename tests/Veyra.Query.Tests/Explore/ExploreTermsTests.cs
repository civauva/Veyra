using Veyra.Core.LogQueries;
using Veyra.Core.Security;
using Veyra.Query.Explore;
using Veyra.Query.Logs;

namespace Veyra.Query.Tests.Explore;

/// <summary>
/// Explore's one query is parsed once and read by every signal (ADR 0058): a term a signal cannot use is reported for
/// that signal with its reason and its place, never ignored.
/// </summary>
public class ExploreTermsTests
{
    [Fact]
    public void Refusals_LogsWithEveryKindOfTerm_RefuseNothing()
    {
        var refusals = Refusals(
            "service:orders env:production host:web-1 level>=warning trace:4bf92f3577b34da6a3ce929d0e0e4736 "
                + "span:00f067aa0ba902b7 stack:PspClient.cs customer.id:88412 \"timed out\" payment",
            ExploreSignal.Logs);

        Assert.Empty(refusals);
    }

    [Fact]
    public void Refusals_TracesWithTheTermsTheyShare_RefuseNothing()
    {
        var refusals = Refusals(
            "service:orders env:production host:web-1 trace:4bf92f3577b34da6a3ce929d0e0e4736 customer.id:88412 "
                + "\"POST /orders\" checkout",
            ExploreSignal.Traces);

        Assert.Empty(refusals);
    }

    [Theory]
    [InlineData("level:error", "level")]
    [InlineData("level>=warning", "level")]
    [InlineData("span:00f067aa0ba902b7", "span")]
    [InlineData("stack:PspClient.cs", "stack")]
    public void Refusals_TracesWithALogOnlyTerm_SayWhyAndWhere(string text, string named)
    {
        var refusal = Assert.Single(Refusals($"service:orders {text}", ExploreSignal.Traces));

        Assert.Equal(15, refusal.Start);
        Assert.Equal(15 + text.Length, refusal.End);
        Assert.Contains(named, refusal.Reason, StringComparison.Ordinal);
    }

    [Fact]
    public void Refusals_TracesWithAMalformedTrace_SayWhatATraceIdIs()
    {
        var refusal = Assert.Single(Refusals("trace:4bf9", ExploreSignal.Traces));

        Assert.Equal("A trace ID is 32 hexadecimal characters.", refusal.Reason);
        Assert.Empty(Refusals("trace:4bf9", ExploreSignal.Logs));
    }

    [Fact]
    public void Refusals_MetricsWithAnAttribute_SayItIsNotAMetricLabel()
    {
        var refusal = Assert.Single(Refusals("customer.id:88412", ExploreSignal.Metrics));

        Assert.Equal(0, refusal.Start);
        Assert.Equal(17, refusal.End);
        Assert.StartsWith("customer.id is not a metric label", refusal.Reason, StringComparison.Ordinal);
    }

    [Fact]
    public void Refusals_MetricsWithServiceHostAndEnvironment_RefuseNothing()
    {
        Assert.Empty(Refusals("service:orders host:web-1 env:production", ExploreSignal.Metrics));
    }

    [Theory]
    [InlineData("timeout")]
    [InlineData("\"timed out\"")]
    [InlineData("level:error")]
    [InlineData("trace:4bf92f3577b34da6a3ce929d0e0e4736")]
    [InlineData("span:00f067aa0ba902b7")]
    [InlineData("stack:PspClient.cs")]
    public void Refusals_MetricsWithATermOfLogsOrTraces_RefuseIt(string text)
    {
        Assert.Single(Refusals(text, ExploreSignal.Metrics));
    }

    [Fact]
    public void Refusals_MetricsWithTwoServices_RefuseTheSecond()
    {
        var refusal = Assert.Single(Refusals("service:orders service:billing", ExploreSignal.Metrics));

        Assert.Equal(15, refusal.Start);
        Assert.Contains("one service", refusal.Reason, StringComparison.Ordinal);
    }

    [Fact]
    public void Refusals_LogsWithWordsWhenBodiesAreHidden_SayTheTeamsHideThem()
    {
        var access = CallerAccess.Everything with { IsAdmin = false, ShowLogBodies = false };

        var refusal = Assert.Single(Refusals("service:orders timeout", ExploreSignal.Logs, access));

        Assert.Equal(SensitiveData.BodiesProblem, refusal.Reason);
        Assert.Equal(15, refusal.Start);
    }

    [Fact]
    public void Refusals_AnAttributeWhenRequestDetailsAreHidden_AreRefusedForLogsAndTraces()
    {
        var access = CallerAccess.Everything with { IsAdmin = false, ShowRequestDetails = false };

        Assert.Equal(SensitiveData.DetailsProblem, Assert.Single(Refusals("customer.id:88412", ExploreSignal.Logs, access)).Reason);
        Assert.Equal(
            SensitiveData.DetailsProblem,
            Assert.Single(Refusals("customer.id:88412", ExploreSignal.Traces, access)).Reason);
    }

    [Theory]
    [InlineData("service:orders OR service:billing", 0)]
    [InlineData("NOT service:orders", 4)]
    [InlineData("service:ord*", 0)]
    [InlineData("service in [orders, billing]", 0)]
    [InlineData("service!=orders", 0)]
    public void Refusals_MoreThanPlainAnd_AreForLogsOnly(string text, int start)
    {
        Assert.Empty(Refusals(text, ExploreSignal.Logs));

        var traces = Refusals(text, ExploreSignal.Traces);
        var metrics = Refusals(text, ExploreSignal.Metrics);

        Assert.Contains("for log lines", traces[0].Reason, StringComparison.Ordinal);
        Assert.Contains("for log lines", metrics[0].Reason, StringComparison.Ordinal);
        Assert.Equal(start, traces[0].Start);
    }

    private static IReadOnlyList<ExploreRefusal> Refusals(
        string text,
        ExploreSignal signal,
        CallerAccess? access = null)
    {
        var parse = LogQueryParser.Parse(text);

        Assert.Null(parse.Error);

        return ExploreTerms.Refusals(parse.Terms, signal, access ?? CallerAccess.Everything);
    }
}
