using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Time.Testing;
using Veyra.Core.Advice;
using Veyra.Core.Alerts;
using Veyra.Core.Metrics;
using Veyra.Core.Telemetry;
using Veyra.Query.Advice;
using Veyra.Query.Tests.Metrics;

namespace Veyra.Query.Tests.Advice;

/// <summary>The advice sweep's runs: which servers each reads, and what it hands over (VEY-208, ADR 0067).</summary>
public class AdviceSweepRunTests
{
    private static readonly DateTimeOffset _now = new(2026, 12, 7, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Pick_Servers_SqlServersSeenThisWeek_NeverReadFirstThenLongestUnread()
    {
        var blocks = new[]
        {
            Seen("microsoft.sql_server b", "production", _now),
            Seen("microsoft.sql_server a", "production", _now),
            Seen("microsoft.sql_server c", "production", _now),
            Seen("microsoft.sql_server old", "production", _now.AddDays(-8)),
            Seen("postgresql pg-01", "production", _now),
        };
        var read = new Dictionary<string, DateTimeOffset>
        {
            ["microsoft.sql_server a"] = _now.AddMinutes(-15),
            ["microsoft.sql_server c"] = _now.AddMinutes(-30),
        };

        var picked = AdviceSweepRun.Pick(blocks, read, _now);

        Assert.Equal(
            ["microsoft.sql_server b", "microsoft.sql_server c", "microsoft.sql_server a"],
            picked.Select(block => block.Block.Name));
    }

    [Fact]
    public void Pick_ManyServers_ReadsAtMostTwenty_AndAServerOfTwoEnvironmentsOnce()
    {
        var blocks = Enumerable.Range(0, 30)
            .Select(index => Seen($"microsoft.sql_server s{index:00}", "production", _now))
            .Append(Seen("microsoft.sql_server s00", "staging", _now.AddMinutes(-5)))
            .ToList();

        var picked = AdviceSweepRun.Pick(blocks, new Dictionary<string, DateTimeOffset>(), _now);

        Assert.Equal(AdviceSweepRun.MaxServers, picked.Count);
        var twice = Assert.Single(picked, block => block.Block.Name == "microsoft.sql_server s00");
        Assert.Equal("production", twice.Environment);
    }

    [Fact]
    public async Task RunAsync_EachServer_HandsOverItsFindingsAndTuningAsTwoSets()
    {
        var search = new FakeMetricSearch();
        Add(search, "sql-01", "production");
        var reader = new FakeReader();
        var writer = new FakeWriter();
        var run = Run(search, reader, writer);

        var result = await run.RunAsync(default);

        Assert.Equal(new AdviceSweepResult(1, 0, 3), result);
        Assert.Equal(
            [
                (FindingSources.SqlServer, "production", "microsoft.sql_server sql-01", 2),
                (FindingSources.Tuning, "production", "microsoft.sql_server sql-01", 1),
            ],
            writer.Sets.Select(set => (set.Source, set.Environment, set.Name, set.Findings.Count)));
        Assert.Equal([("microsoft.sql_server", "sql-01")], reader.Read);
    }

    [Fact]
    public async Task RunAsync_AServerFails_TheOthersAreStillRead_AndItWaitsItsTurn()
    {
        var search = new FakeMetricSearch();
        Add(search, "sql-01", "production");
        Add(search, "sql-02", "production");
        var reader = new FakeReader { Failing = "sql-01" };
        var writer = new FakeWriter();
        var clock = new FakeTimeProvider(_now);
        var run = Run(search, reader, writer, clock);

        var first = await run.RunAsync(default);
        reader.Failing = null;
        Add(search, "sql-03", "production");
        clock.Advance(TimeSpan.FromMinutes(15));
        reader.Read.Clear();
        await run.RunAsync(default);

        Assert.Equal(new AdviceSweepResult(2, 1, 3), first);
        Assert.Equal("sql-03", reader.Read[0].Server);
        Assert.Contains(("microsoft.sql_server", "sql-01"), reader.Read);
    }

    private static AdviceSweepRun Run(
        FakeMetricSearch search,
        FakeReader reader,
        FakeWriter writer,
        TimeProvider? clock = null) =>
        new(search, reader, writer, clock ?? new FakeTimeProvider(_now), NullLogger<AdviceSweepRun>.Instance);

    private static MetricBlockSeen Seen(string name, string environment, DateTimeOffset lastSeen) =>
        new(
            new TelemetryBlock(AlertBlockKind.Database, name),
            environment,
            null,
            [],
            1,
            new Dictionary<string, string>(),
            lastSeen.AddDays(-30),
            lastSeen);

    private static void Add(FakeMetricSearch search, string server, string environment) =>
        search.Add(new MetricSeries(
            0,
            "sqlserver.server.info",
            MetricKind.Gauge,
            "1",
            string.Empty,
            MetricTemporality.Unspecified,
            false,
            null,
            environment,
            null,
            new Dictionary<string, string>(),
            new Dictionary<string, string>(),
            _now.AddDays(-1),
            _now,
            TelemetryBlock.Database("microsoft.sql_server", server)));

    private sealed class FakeReader : IServerAdviceReader
    {
        public string? Failing { get; set; }

        public List<(string Engine, string Server)> Read { get; } = [];

        public Task<ServerAdvice> ReadAsync(string engine, string server, CancellationToken cancellationToken)
        {
            Read.Add((engine, server));

            if (server == Failing)
            {
                throw new InvalidOperationException("The server's reads failed.");
            }

            return Task.FromResult(new ServerAdvice([Finding("cpu"), Finding("workers")], [Finding("index")]));
        }

        private static FoundFinding Finding(string key) =>
            new(key, null, key, "Why.", "Fix.", null, AlertSeverity.Advice, null, "/databases");
    }

    private sealed class FakeWriter : IFindingWriter
    {
        public List<FindingSet> Sets { get; } = [];

        public Task ReplaceAsync(FindingSet found, CancellationToken cancellationToken)
        {
            Sets.Add(found);

            return Task.CompletedTask;
        }
    }
}
