using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using OpenTelemetry.Proto.Logs.V1;
using Veyra.Core.Agents;
using Veyra.Core.LogQueries;
using Veyra.Core.LogRules;
using Veyra.Core.Security;
using Veyra.Core.Telemetry;
using Veyra.Core.Uptime;
using Veyra.Ingestion.Flow;
using Veyra.Ingestion.Pipeline;
using Veyra.Testing;
using static Veyra.Ingestion.Tests.Otlp.OtlpRequests;

namespace Veyra.Ingestion.Tests.Pipeline;

public class LogPipelineTests
{
    private static readonly IngestionKeyCheck _anyEnvironment = new(true, Guid.NewGuid(), null);

    private static readonly IngestionKeyCheck _agent = new(true, Guid.NewGuid(), null) { FromAgent = true };

    private static readonly IngestionKeyCheck _browser =
        new(true, Guid.NewGuid(), ["production"]) { FromBrowser = true };

    [Fact]
    public void Accept_KeyForAllEnvironments_QueuesEveryRecord()
    {
        var queue = Queue(capacity: 10);
        var pipeline = new LogPipeline(queue, Activity(10), Audit(10), new RecordingProbes(), TimeProvider.System);

        var result = pipeline.Accept(Single("payments", "production", Record("a"), Record("b")), _anyEnvironment);

        Assert.Equal(new IngestResult(2, 0, null, QueueFull: false), result);
        Assert.Equal(2, queue.QueuedRecords);
    }

    [Fact]
    public void Accept_KeyLimitedToOtherEnvironment_RejectsItsRecordsWithAReason()
    {
        var queue = Queue(capacity: 10);
        var pipeline = new LogPipeline(queue, Activity(10), Audit(10), new RecordingProbes(), TimeProvider.System);
        var stagingOnly = new IngestionKeyCheck(true, Guid.NewGuid(), ["staging"]);
        var request = Single("payments", "production", Record("a"));
        request.ResourceLogs.Add(Single("payments", "staging", Record("b")).ResourceLogs[0]);

        var result = pipeline.Accept(request, stagingOnly);

        Assert.Equal(1, result.Accepted);
        Assert.Equal(1, result.Rejected);
        Assert.Contains("production", result.RejectionReason, StringComparison.Ordinal);
    }

    [Fact]
    public void Accept_HugeLine_IsCutToTheLimitsOfALogLine()
    {
        var queue = Queue(capacity: 10);
        var huge = Record(new string('x', LogLimits.MaxBodyLength + 10));
        huge.Attributes.Add(Attribute("payload", new string('y', LogLimits.MaxValueLength + 10)));
        huge.Attributes.Add(Attribute("exception.stacktrace", new string('z', LogLimits.MaxStackTraceLength + 10)));

        for (var index = 0; index < LogLimits.MaxAttributes + 10; index++)
        {
            huge.Attributes.Add(Attribute($"extra.{index:D3}", "v"));
        }

        new LogPipeline(queue, Activity(10), Audit(10), new RecordingProbes(), TimeProvider.System)
            .Accept(Single("payments", null, huge), _anyEnvironment);

        Assert.True(queue.TryRead(out var batch));
        var line = Assert.Single(batch);
        Assert.Equal(LogLimits.MaxBodyLength, line.Body.Length);
        Assert.Equal(LogLimits.MaxValueLength, line.Attributes["payload"].Length);
        Assert.Equal(LogLimits.MaxStackTraceLength, line.Attributes["exception.stacktrace"].Length);
        Assert.Equal(LogLimits.MaxAttributes, line.Attributes.Count);
    }

    [Fact]
    public void Accept_QueryPlanOfTheAgentsReads_IsKeptWhole()
    {
        var activity = Activity(10);
        var plan = Record(new string('p', LogLimits.MaxBodyLength * 4));
        plan.Attributes.Add(Attribute("veyra_record", "sqlserver.plan"));

        new LogPipeline(Queue(10), activity, Audit(10), new RecordingProbes(), TimeProvider.System)
            .Accept(Single("sql-prod-01", null, plan), _agent);

        Assert.True(activity.TryRead(out var batch));
        var row = Assert.IsType<Core.Activity.ActivityRecord>(Assert.Single(batch));
        Assert.Equal(LogLimits.MaxBodyLength * 4, row.Body.Length);
    }

    [Fact]
    public void Accept_QueueFull_RejectsTheWholeRequestSoTheSenderRetries()
    {
        var queue = Queue(capacity: 2);
        var pipeline = new LogPipeline(queue, Activity(10), Audit(10), new RecordingProbes(), TimeProvider.System);
        pipeline.Accept(Single("payments", null, Record("a"), Record("b")), _anyEnvironment);

        var result = pipeline.Accept(Single("payments", null, Record("c")), _anyEnvironment);

        Assert.True(result.QueueFull);
        Assert.Equal(2, queue.QueuedRecords);
    }

    [Fact]
    public async Task WriterService_QueuedRecords_AreWrittenAndFreeTheQueue()
    {
        var queue = Queue(capacity: 10);
        var writer = new RecordingWriter(failuresBeforeSuccess: 0);
        new LogPipeline(queue, Activity(10), Audit(10), new RecordingProbes(), TimeProvider.System)
            .Accept(Single("payments", null, Record("a"), Record("b")), _anyEnvironment);
        using var service = Service(queue, writer, new RecordingLive());

        await service.StartAsync(CancellationToken.None);
        await WaitUntilAsync(() => writer.Written.Count == 2);
        await service.StopAsync(CancellationToken.None);

        Assert.Equal(["a", "b"], writer.Written.Select(record => record.Body));
        Assert.Equal(0, queue.QueuedRecords);
    }

    [Fact]
    public async Task WriterService_RulesInUse_WritesTheLinesEachRuleMatchedWithTheBatch()
    {
        var queue = Queue(capacity: 10);
        var writer = new RecordingWriter(failuresBeforeSuccess: 1);
        var rule = Guid.CreateVersion7();
        var rules = new LogRuleMatchers();
        rules.Use(new LogRuleSet([new LogRuleMatch(rule, 2, null, LogQueryParser.Parse("timeout").Root!)]));
        new LogPipeline(queue, Activity(10), Audit(10), new RecordingProbes(), TimeProvider.System)
            .Accept(
                Single("payments", null, Record("a timeout"), Record("fine"), Record("another timeout")),
                _anyEnvironment);
        using var service = Service(queue, writer, new RecordingLive(), rules);

        await service.StartAsync(CancellationToken.None);
        await WaitUntilAsync(() => writer.Written.Count == 3, TimeSpan.FromSeconds(10));
        await service.StopAsync(CancellationToken.None);

        // Counted once, though the batch was written twice: the counts go with the lines that were stored.
        var count = Assert.Single(writer.RuleCounts);
        Assert.Equal((rule, 2, 2L), (count.Rule, count.Version, count.Lines));
    }

    [Fact]
    public async Task WriterService_WrittenBatch_IsHandedToTheLiveStreamsAfterItIsStored()
    {
        var queue = Queue(capacity: 10);
        var writer = new RecordingWriter(failuresBeforeSuccess: 1);
        var live = new RecordingLive();
        new LogPipeline(queue, Activity(10), Audit(10), new RecordingProbes(), TimeProvider.System)
            .Accept(Single("payments", null, Record("a"), Record("b")), _anyEnvironment);
        using var service = Service(queue, writer, live);

        await service.StartAsync(CancellationToken.None);
        await WaitUntilAsync(() => live.Logs.Count == 2, TimeSpan.FromSeconds(10));
        await service.StopAsync(CancellationToken.None);

        // The failed attempt hands nothing over, so a retried batch is not shown twice.
        Assert.Equal(["a", "b"], live.Logs.Select(record => record.Body));
    }

    [Fact]
    public async Task WriterService_LiveFails_TheBatchStaysWrittenAndIsNotRetried()
    {
        var queue = Queue(capacity: 10);
        var writer = new RecordingWriter(failuresBeforeSuccess: 0);
        new LogPipeline(queue, Activity(10), Audit(10), new RecordingProbes(), TimeProvider.System)
            .Accept(Single("payments", null, Record("a")), _anyEnvironment);
        using var service = Service(queue, writer, new RecordingLive { Fails = true });

        await service.StartAsync(CancellationToken.None);
        await WaitUntilAsync(() => queue.QueuedRecords == 0);
        await service.StopAsync(CancellationToken.None);

        Assert.Equal(1, writer.Attempts);
    }

    [Fact]
    public async Task WriterService_DatabaseFailsOnce_RetriesTheSameBatch()
    {
        var queue = Queue(capacity: 10);
        var writer = new RecordingWriter(failuresBeforeSuccess: 1);
        new LogPipeline(queue, Activity(10), Audit(10), new RecordingProbes(), TimeProvider.System).Accept(
            Single("payments", null, Record("a")),
            _anyEnvironment);
        using var service = Service(queue, writer, new RecordingLive());

        await service.StartAsync(CancellationToken.None);
        await WaitUntilAsync(() => writer.Written.Count == 1, TimeSpan.FromSeconds(10));
        await service.StopAsync(CancellationToken.None);

        Assert.Equal(2, writer.Attempts);
        Assert.Equal(0, queue.QueuedRecords);
    }

    [Fact]
    public void Accept_RowsOfTheAgentsOwnQueries_GoToTheActivityQueueAndTheRestStaysLogs()
    {
        var queue = Queue(capacity: 10);
        var activity = Activity(10);
        var row = Record("SELECT 1");
        row.Attributes.Add(Attribute("veyra_record", "sqlserver.session"));
        row.Attributes.Add(Attribute("session_id", "57"));

        var result = new LogPipeline(queue, activity, Audit(10), new RecordingProbes(), TimeProvider.System)
            .Accept(Single("payments", null, row, Record("a")), _anyEnvironment);

        Assert.Equal(2, result.Accepted);
        Assert.Equal(1, queue.QueuedRecords);
        Assert.Equal(1, activity.QueuedRecords);
    }

    [Fact]
    public void Accept_EventsReadsBookmark_IsDroppedAndNeverALogRecord()
    {
        var queue = Queue(capacity: 10);
        var activity = Activity(10);
        var row = Record("");
        row.Attributes.Add(Attribute("veyra_record", "sqlserver.bookmark"));
        row.Attributes.Add(Attribute("sample", "1764000000000"));

        var result = new LogPipeline(queue, activity, Audit(10), new RecordingProbes(), TimeProvider.System)
            .Accept(Single("sql-prod-01", null, row, Record("a")), _anyEnvironment);

        // The events read ends with its bookmark for the Collector to pass to the next read (VEY-96). It is accepted,
        // so the sender never retries it, and Veyra keeps nothing of it.
        Assert.Equal(2, result.Accepted);
        Assert.Equal(1, queue.QueuedRecords);
        Assert.Equal(0, activity.QueuedRecords);
    }

    [Fact]
    public void Accept_ProbeAnswer_GoesToTheProbesWithTheSendersKeyAndNotToTheLogs()
    {
        var queue = Queue(capacity: 10);
        var probes = new RecordingProbes();
        var row = Record("probe");
        row.Attributes.Add(Attribute("veyra_record", "sqlserver.probe"));
        row.Attributes.Add(Attribute("probe", "0195a000000070008000000000000001"));

        var result = new LogPipeline(queue, Activity(10), Audit(10), probes, TimeProvider.System)
            .Accept(Single("otelcol-contrib", null, row, Record("a")), _agent);

        Assert.Equal(2, result.Accepted);
        Assert.Equal(1, queue.QueuedRecords);
        var report = Assert.Single(probes.Reports);
        Assert.Equal(_agent.KeyId, report.KeyId);
        Assert.Equal("0195a000000070008000000000000001", report.Attributes["probe"]);
    }

    [Fact]
    public void Accept_ProbesRefuse_RejectsTheWholeRequestSoTheSenderRetries()
    {
        var queue = Queue(capacity: 10);
        var row = Record("probe");
        row.Attributes.Add(Attribute("veyra_record", "sqlserver.probe"));

        var result = new LogPipeline(queue, Activity(10), Audit(10), new RecordingProbes { Full = true }, TimeProvider.System)
            .Accept(Single("otelcol-contrib", null, row, Record("a")), _agent);

        Assert.True(result.QueueFull);
        Assert.Equal(0, queue.QueuedRecords);
    }

    [Fact]
    public void Accept_ProbeAnswerFromAKeyThatIsNoAgents_IsRefusedAndCounted()
    {
        var queue = Queue(capacity: 10);
        var probes = new RecordingProbes();
        var flow = Flow(queue);
        var row = Record("probe");
        row.Attributes.Add(Attribute("veyra_record", "sqlserver.probe"));
        row.Attributes.Add(Attribute("probe", "0195a000000070008000000000000001"));

        var result = new LogPipeline(queue, Activity(10), Audit(10), probes, TimeProvider.System, flow)
            .Accept(Single("otelcol-contrib", null, row, Record("a")), _anyEnvironment);

        Assert.Empty(probes.Reports);
        Assert.Equal((1, 1), (result.Accepted, result.Rejected));
        Assert.Equal(1, queue.QueuedRecords);
        Assert.Equal(1, flow.Snapshot().ForbiddenLastHour);
    }

    [Fact]
    public void Accept_AuditRecordFromABrowserKey_NeverReachesTheAuditTrailOrTheLogs()
    {
        var queue = Queue(capacity: 10);
        var audit = Audit(10);
        var flow = Flow(queue);
        var forged = Record("Gave mallory the Admin role");
        forged.EventName = "audit.role.granted";

        var result = new LogPipeline(queue, Activity(10), audit, new RecordingProbes(), TimeProvider.System, flow)
            .Accept(Single("shop-web", "production", forged, Record("a")), _browser);

        Assert.Equal(0, audit.QueuedRecords);
        Assert.Equal(1, queue.QueuedRecords);
        Assert.Equal((1, 1), (result.Accepted, result.Rejected));
        Assert.Contains("audit", result.RejectionReason, StringComparison.Ordinal);
        Assert.Equal(1, flow.Snapshot().ForbiddenLastHour);
    }

    [Theory]
    [InlineData("sqlserver.session")]
    [InlineData("sqlserver.bookmark")]
    [InlineData("windows.service")]
    public void Accept_AgentRecordFromABrowserKey_IsRefused(string kind)
    {
        var queue = Queue(capacity: 10);
        var activity = Activity(10);
        var events = new RecordingServiceEvents();
        var row = Record("forged");
        row.Attributes.Add(Attribute("veyra_record", kind));
        row.Attributes.Add(Attribute("session_id", "57"));

        var result = new LogPipeline(
                queue,
                activity,
                Audit(10),
                new RecordingProbes(),
                TimeProvider.System,
                null,
                events)
            .Accept(Single("shop-web", "production", row), _browser);

        Assert.Equal((0, 1), (result.Accepted, result.Rejected));
        Assert.Equal(0, activity.QueuedRecords);
        Assert.Equal(0, queue.QueuedRecords);
        Assert.Empty(events.Reports);
    }

    [Fact]
    public void Accept_ServiceEvent_GoesToTheUptimeChecksWithItsHostAndNotToTheLogs()
    {
        var queue = Queue(capacity: 10);
        var events = new RecordingServiceEvents();
        var row = Record("The Print Spooler service entered the stopped state.");
        row.Attributes.Add(Attribute("veyra_record", "windows.service"));
        row.Attributes.Add(Attribute("windows.event.id", "7036"));
        var request = Single("otelcol-contrib", "production", row, Record("a"));
        request.ResourceLogs[0].Resource.Attributes.Add(Attribute("host.name", "WIN-01"));

        var result = new LogPipeline(
                queue,
                Activity(10),
                Audit(10),
                new RecordingProbes(),
                TimeProvider.System,
                null,
                events)
            .Accept(request, _anyEnvironment);

        Assert.Equal(2, result.Accepted);
        Assert.Equal(1, queue.QueuedRecords);
        var report = Assert.Single(events.Reports);
        Assert.Equal(("production", "WIN-01"), (report.Environment, report.HostName));
        Assert.Equal("7036", report.Attributes["windows.event.id"]);
    }

    [Fact]
    public void Accept_ServiceEventsRefused_RejectsTheWholeRequestSoTheSenderRetries()
    {
        var row = Record("stopped");
        row.Attributes.Add(Attribute("veyra_record", "windows.service"));

        var result = new LogPipeline(
                Queue(10),
                Activity(10),
                Audit(10),
                new RecordingProbes(),
                TimeProvider.System,
                null,
                new RecordingServiceEvents { Full = true })
            .Accept(Single("otelcol-contrib", "production", row), _anyEnvironment);

        Assert.True(result.QueueFull);
    }

    [Fact]
    public void Accept_AuditRecord_GoesToTheAuditTrailOnly()
    {
        var queue = Queue(capacity: 10);
        var audit = Audit(10);
        var granted = Record("Gave marko.p the Admin role");
        granted.EventName = "audit.role.granted";
        granted.Attributes.Add(Attribute("enduser.id", "ana.k"));
        granted.Attributes.Add(Attribute("audit.target", "user marko.p"));
        granted.Attributes.Add(Attribute("audit.outcome", "success"));

        var result = new LogPipeline(queue, Activity(10), audit, new RecordingProbes(), TimeProvider.System)
            .Accept(Single("vpower", "production", granted, Record("a")), _anyEnvironment);

        Assert.Equal(2, result.Accepted);
        Assert.Equal(1, queue.QueuedRecords);
        Assert.True(audit.TryRead(out var batch));
        var record = Assert.Single(batch);
        Assert.Equal(
            ("vpower", "production", "audit.role.granted", "ana.k", "user marko.p", "success"),
            (record.ServiceName, record.Environment, record.Action, record.Actor, record.Target, record.Outcome));
        Assert.Equal("Gave marko.p the Admin role", record.Body);
    }

    [Fact]
    public void Accept_EventNameOutsideThePrefix_StaysALogRecord()
    {
        var queue = Queue(capacity: 10);
        var audit = Audit(10);
        var other = Record("a");
        other.EventName = "auditing.started";

        new LogPipeline(queue, Activity(10), audit, new RecordingProbes(), TimeProvider.System)
            .Accept(Single("vpower", "production", other), _anyEnvironment);

        Assert.Equal(1, queue.QueuedRecords);
        Assert.Equal(0, audit.QueuedRecords);
    }

    [Fact]
    public void Accept_AuditQueueFull_RejectsTheRequestSoTheSenderRetries()
    {
        var granted = Record("Gave marko.p the Admin role");
        granted.EventName = "audit.role.granted";

        var result = new LogPipeline(Queue(10), Activity(10), Audit(0), new RecordingProbes(), TimeProvider.System)
            .Accept(Single("vpower", "production", granted), _anyEnvironment);

        Assert.True(result.QueueFull);
    }

    private static IngestionFlow Flow(LogQueue logs) =>
        new(
            logs,
            new SpanQueue(new TestOptionsMonitor<IngestionOptions>(new IngestionOptions())),
            new MetricQueue(new TestOptionsMonitor<IngestionOptions>(new IngestionOptions())),
            TimeProvider.System);

    private static AuditQueue Audit(int capacity) =>
        new(new TestOptionsMonitor<IngestionOptions>(new IngestionOptions { MaxQueueLength = capacity }));

    private static ActivityQueue Activity(int capacity) =>
        new(new TestOptionsMonitor<IngestionOptions>(new IngestionOptions { MaxQueueLength = capacity }));

    private static LogQueue Queue(int capacity) =>
        new(new TestOptionsMonitor<IngestionOptions>(new IngestionOptions { MaxQueueLength = capacity }));

    private static LogWriterService Service(
        LogQueue queue,
        ILogWriter writer,
        ILiveTelemetry live,
        ILogRuleMatchers? rules = null) => new(
        queue,
        writer,
        live,
        TimeProvider.System,
        NullLogger<LogWriterService>.Instance,
        rules: rules);

    private static async Task WaitUntilAsync(Func<bool> condition, TimeSpan? timeout = null)
    {
        var deadline = DateTime.UtcNow + (timeout ?? TimeSpan.FromSeconds(5));

        while (!condition() && DateTime.UtcNow < deadline)
        {
            await Task.Delay(20);
        }

        Assert.True(condition(), "The condition was not met in time.");
    }

    private sealed class RecordingProbes : IAgentProbeReports
    {
        public bool Full { get; init; }

        public List<AgentProbeReport> Reports { get; } = [];

        public bool TryAccept(AgentProbeReport report)
        {
            if (Full)
            {
                return false;
            }

            Reports.Add(report);

            return true;
        }
    }

    private sealed class RecordingServiceEvents : IServiceEventReports
    {
        public bool Full { get; init; }

        public List<ServiceEventReport> Reports { get; } = [];

        public bool TryAccept(IReadOnlyList<ServiceEventReport> reports)
        {
            if (Full)
            {
                return false;
            }

            Reports.AddRange(reports);

            return true;
        }
    }

    private sealed class RecordingLive : ILiveTelemetry
    {
        public bool Fails { get; init; }

        public List<Core.Telemetry.LogRecord> Logs { get; } = [];

        public void LogsWritten(IReadOnlyList<Core.Telemetry.LogRecord> records)
        {
            if (Fails)
            {
                throw new InvalidOperationException("Live is broken.");
            }

            lock (Logs)
            {
                Logs.AddRange(records);
            }
        }

        public void SpansWritten(IReadOnlyList<LiveCount> counts)
        {
        }

        public void PointsWritten(IReadOnlyList<LiveCount> counts)
        {
        }
    }

    private sealed class RecordingWriter(int failuresBeforeSuccess) : ILogWriter
    {
        private int _failuresLeft = failuresBeforeSuccess;

        public List<Core.Telemetry.LogRecord> Written { get; } = [];

        public int Attempts { get; private set; }

        public List<LogRuleCount> RuleCounts { get; } = [];

        public Task WriteAsync(
            IReadOnlyList<Core.Telemetry.LogRecord> records,
            IReadOnlyList<LogRuleCount> ruleCounts,
            CancellationToken cancellationToken)
        {
            Attempts++;

            if (_failuresLeft-- > 0)
            {
                throw new InvalidOperationException("Database unavailable.");
            }

            lock (Written)
            {
                Written.AddRange(records);
                RuleCounts.AddRange(ruleCounts);
            }

            return Task.CompletedTask;
        }
    }
}
