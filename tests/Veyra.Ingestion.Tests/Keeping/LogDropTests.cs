using OpenTelemetry.Proto.Logs.V1;
using Veyra.Core.LogKeeping;
using Veyra.Core.Security;
using Veyra.Core.Telemetry;
using Veyra.Ingestion.Flow;
using Veyra.Ingestion.Keeping;
using Veyra.Ingestion.Pipeline;
using Veyra.Testing;
using static Veyra.Ingestion.Tests.Otlp.OtlpRequests;

namespace Veyra.Ingestion.Tests.Keeping;

public sealed class LogDropTests
{
    private static readonly Guid _chatty = Guid.NewGuid();

    private static readonly IngestionKeyCheck _key = new(true, Guid.NewGuid(), null);

    [Fact]
    public void Match_LineOfARuleThatIsOn_NamesTheFirstRule()
    {
        var filter = LogDropFilter.Compile(
        [
            new LogDropRule(Guid.NewGuid(), "service:other", true),
            new LogDropRule(_chatty, "level:debug AND service:chatty", true),
            new LogDropRule(Guid.NewGuid(), "service:chatty", true),
        ]);

        Assert.Equal(_chatty, filter.Match(Line("chatty", LogSeverity.Debug, "polling")));
        Assert.Null(filter.Match(Line("payments", LogSeverity.Debug, "polling")));
    }

    [Fact]
    public void Compile_RuleSwitchedOffOrNoLongerParsing_DropsNothing()
    {
        var filter = LogDropFilter.Compile(
        [
            new LogDropRule(Guid.NewGuid(), "service:chatty", false),
            new LogDropRule(Guid.NewGuid(), "level:loud", true),
        ]);

        Assert.True(filter.IsEmpty);
    }

    [Fact]
    public void Match_RuleOnAWord_ReadsTheMessage()
    {
        var filter = LogDropFilter.Compile([new LogDropRule(_chatty, "heartbeat", true)]);

        Assert.Equal(_chatty, filter.Match(Line("api", LogSeverity.Information, "heartbeat sent")));
        Assert.Null(filter.Match(Line("api", LogSeverity.Information, "order placed")));
    }

    [Fact]
    public void Accept_DropRule_QueuesTheOthersAndCountsTheDroppedByRule()
    {
        var (pipeline, queue, flow) = Pipeline([new LogDropRule(_chatty, "level:debug", true)]);

        var result = pipeline.Accept(
            Single("chatty", "production", Record("polling", SeverityNumber.Debug), Record("order placed")),
            _key);

        Assert.Equal(2, result.Accepted);
        Assert.Equal(1, queue.QueuedRecords);

        var drops = Assert.Single(flow.Snapshot().RuleDrops);
        Assert.Equal(new LogRuleDrops(_chatty, _key.KeyId, 1), drops);
        Assert.Equal(1, flow.Snapshot().Queues.Single(q => q.Signal == IngestSignal.Logs).RuleDroppedLastHour);
    }

    [Fact]
    public void Accept_KeysMinimumLevel_DropsLinesBelowItButKeepsLinesWithoutALevel()
    {
        var (pipeline, queue, flow) = Pipeline([]);
        var warningsUp = _key with { MinimumLevel = LogSeverity.Warning };

        pipeline.Accept(
            Single(
                "api",
                "production",
                Record("debugging", SeverityNumber.Debug),
                Record("slow", SeverityNumber.Warn),
                Record("no level", SeverityNumber.Unspecified)),
            warningsUp);

        Assert.Equal(2, queue.QueuedRecords);
        Assert.Equal(new LogRuleDrops(null, _key.KeyId, 1), Assert.Single(flow.Snapshot().RuleDrops));
    }

    private static (LogPipeline Pipeline, LogQueue Queue, IngestionFlow Flow) Pipeline(IReadOnlyList<LogDropRule> rules)
    {
        var options = new TestOptionsMonitor<IngestionOptions>(new IngestionOptions { MaxQueueLength = 100 });
        var queue = new LogQueue(options);
        var flow = new IngestionFlow(queue, new SpanQueue(options), new MetricQueue(options), TimeProvider.System);
        var store = new LogDropRuleStore(null, TimeProvider.System);
        store.Apply(rules);

        var pipeline = new LogPipeline(
            queue,
            new ActivityQueue(options),
            new AuditQueue(options),
            new NoAgentProbeReports(),
            TimeProvider.System,
            flow,
            dropRules: store);

        return (pipeline, queue, flow);
    }

    private static Core.Telemetry.LogRecord Line(string service, LogSeverity severity, string body) => new(
        DateTimeOffset.UnixEpoch,
        DateTimeOffset.UnixEpoch,
        severity,
        severity.ToString(),
        body,
        service,
        "production",
        null,
        null,
        new Dictionary<string, string>(),
        new Dictionary<string, string>());
}
