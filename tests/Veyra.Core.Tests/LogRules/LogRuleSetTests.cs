using Veyra.Core.Alerts;
using Veyra.Core.LogQueries;
using Veyra.Core.LogRules;
using Veyra.Core.Telemetry;

namespace Veyra.Core.Tests.LogRules;

/// <summary>
/// Alert rules on log queries matched as lines are written (ADR 0060 section 5): each rule's matching lines are counted
/// per minute, and only the rules a line could match are tested.
/// </summary>
public class LogRuleSetTests
{
    private static readonly DateTimeOffset _at = new(2026, 12, 7, 10, 3, 20, TimeSpan.Zero);

    private static readonly Guid _billing = Guid.Parse("0193a0c4-0000-7000-8000-000000000001");

    private static readonly Guid _orders = Guid.Parse("0193a0c4-0000-7000-8000-000000000002");

    [Fact]
    public void Count_LinesOfOneMinute_CountsTheMatchingLinesOfEachRuleInThatMinute()
    {
        var set = Set(Rule(_billing, "service:billing AND level>=error AND \"Charge for\""), Rule(_orders, "timeout"));

        var counts = set.Count(
        [
            Record("Charge for order 1 failed", LogSeverity.Error, "billing"),
            Record("Charge for order 2 failed", LogSeverity.Fatal, "billing"),
            Record("Charge for order 3 retried", LogSeverity.Warning, "billing"),
            Record("a timeout in orders", LogSeverity.Information, "orders"),
            Record("all fine", LogSeverity.Error, "orders"),
        ]);

        Assert.Equal(
            [
                new LogRuleCount(_billing, 1, Minute(_at), 2),
                new LogRuleCount(_orders, 1, Minute(_at), 1),
            ],
            counts.OrderBy(count => count.Rule));
    }

    [Fact]
    public void Count_LinesOfTwoMinutes_CountsEachMinuteApart()
    {
        var set = Set(Rule(_orders, "timeout"));

        var counts = set.Count(
        [
            Record("a timeout", at: _at),
            Record("another timeout", at: _at.AddSeconds(30)),
            Record("a third timeout", at: _at.AddSeconds(50)),
        ]);

        Assert.Equal(
            [
                new LogRuleCount(_orders, 1, Minute(_at), 2),
                new LogRuleCount(_orders, 1, Minute(_at).AddMinutes(1), 1),
            ],
            counts.OrderBy(count => count.Minute));
    }

    [Fact]
    public void Count_RuleWithAnEnvironment_CountsOnlyThatEnvironmentsLines()
    {
        var set = Set(Rule(_orders, "timeout", environment: "production"));

        var counts = set.Count(
        [
            Record("a timeout", environment: "production"),
            Record("a timeout", environment: "staging"),
            Record("a timeout", environment: null),
        ]);

        Assert.Equal([new LogRuleCount(_orders, 1, Minute(_at), 1)], counts);
    }

    [Fact]
    public void Count_NewVersionOfARule_CountsUnderThatVersion()
    {
        var set = Set(Rule(_orders, "timeout", version: 3));

        var counts = set.Count([Record("a timeout")]);

        Assert.Equal([new LogRuleCount(_orders, 3, Minute(_at), 1)], counts);
    }

    [Fact]
    public void Count_NoMatchingLines_CountsNothing()
    {
        var set = Set(Rule(_orders, "timeout"));

        Assert.Empty(set.Count([Record("all fine")]));
        Assert.Empty(LogRuleSet.Empty.Count([Record("a timeout")]));
    }

    [Theory]
    [InlineData("service:billing timeout", "billing", LogSeverity.Information, true)]
    [InlineData("service:billing timeout", "orders", LogSeverity.Information, false)]
    [InlineData("service in [billing, orders] timeout", "orders", LogSeverity.Information, true)]
    [InlineData("service:bill* timeout", "billing", LogSeverity.Information, true)]
    [InlineData("service!=billing timeout", "orders", LogSeverity.Information, true)]
    [InlineData("level>=error timeout", "orders", LogSeverity.Warning, false)]
    [InlineData("level>=error timeout", "orders", LogSeverity.Error, true)]
    [InlineData("level>warn timeout", "orders", LogSeverity.Error, true)]
    [InlineData("level:error timeout", "orders", LogSeverity.Fatal, false)]
    [InlineData("level in [warn, error] timeout", "orders", LogSeverity.Information, false)]
    [InlineData("level in [warn, error] timeout", "orders", LogSeverity.Warning, true)]
    [InlineData("service:billing OR timeout", "orders", LogSeverity.Information, true)]
    [InlineData("NOT level>=error timeout", "orders", LogSeverity.Information, true)]
    public void Count_PrefilterOnServiceAndLevel_MeansWhatTheQuerySays(
        string query,
        string service,
        LogSeverity severity,
        bool counted)
    {
        var set = Set(Rule(_orders, query));

        var counts = set.Count([Record("a timeout", severity, service)]);

        Assert.Equal(counted, counts.Count == 1);
    }

    [Theory]
    [InlineData("service:billing", "billing", true)]
    [InlineData("service:billing", "orders", false)]
    [InlineData("service in [billing, payments]", "payments", true)]
    [InlineData("level>=error", "billing", false)]
    [InlineData("service:bill*", "orders", true)]
    [InlineData("service:billing OR timeout", "orders", true)]
    public void Candidates_PrefilterOnServiceAndLevel_LeavesOnlyTheRulesALineCouldMatch(
        string query,
        string service,
        bool candidate)
    {
        var set = Set(Rule(_orders, query));

        Assert.Equal(candidate ? 1 : 0, set.Candidates(Record("a line", LogSeverity.Information, service)));
    }

    [Fact]
    public void Count_ManyRulesOverManyLines_AllocatesNothingPerLine()
    {
        var rules = Enumerable.Range(0, 200)
            .Select(index => Rule(Guid.CreateVersion7(), $"service:service-{index % 20} AND level>=warn AND code:{index}"))
            .ToArray();
        var set = Set(rules);
        var lines = Enumerable.Range(0, 1_000)
            .Select(index => Record(
                "a line",
                LogSeverity.Error,
                $"service-{index % 20}",
                attributes: new Dictionary<string, string>(StringComparer.Ordinal) { ["code"] = $"{index % 200}" }))
            .ToArray();
        set.Count(lines);

        for (var warm = 0; warm < 5; warm++)
        {
            Match(set, lines);
        }

        var before = GC.GetAllocatedBytesForCurrentThread();
        var matched = 0;

        for (var round = 0; round < 20; round++)
        {
            matched += Match(set, lines);
        }

        // A fixed few hundred bytes come from the runtime itself; a line that allocated would add up to many kilobytes.
        Assert.Equal(20_000, matched);
        Assert.InRange(GC.GetAllocatedBytesForCurrentThread() - before, 0, 1_024);
    }

    private static int Match(LogRuleSet set, LogRecord[] lines)
    {
        var matched = 0;

        foreach (var line in lines)
        {
            matched += set.Matching(line);
        }

        return matched;
    }

    private static LogRuleSet Set(params LogRuleMatch[] rules) => new(rules);

    private static LogRuleMatch Rule(Guid id, string query, string? environment = null, int version = 1)
    {
        var parse = LogQueryParser.Parse(query);
        Assert.Null(parse.Error);

        return new LogRuleMatch(id, version, environment, parse.Root!);
    }

    private static DateTimeOffset Minute(DateTimeOffset at) =>
        new(at.Year, at.Month, at.Day, at.Hour, at.Minute, 0, TimeSpan.Zero);

    private static LogRecord Record(
        string body,
        LogSeverity severity = LogSeverity.Information,
        string service = "orders",
        string? environment = "production",
        DateTimeOffset? at = null,
        IReadOnlyDictionary<string, string>? attributes = null) =>
        new(
            at ?? _at,
            at ?? _at,
            severity,
            null,
            body,
            service,
            environment,
            null,
            null,
            attributes ?? new Dictionary<string, string>(StringComparer.Ordinal),
            new Dictionary<string, string>(StringComparer.Ordinal),
            AlertBlockKind.Service,
            "web-1");
}
