using Microsoft.Extensions.Configuration;
using Veyra.Core.Agents;
using Veyra.Core.Alerts;
using Veyra.Core.Flow;
using Veyra.Core.Metrics;
using Veyra.Core.Telemetry;
using Veyra.Query.Flow;

namespace Veyra.Query.Tests.Flow;

/// <summary>The Data flow screen's answer (VEY-125, ADR 0045), built without a database.</summary>
public sealed class DataFlowBuilderTests
{
    private static readonly DateTimeOffset _now = new(2026, 11, 30, 12, 0, 0, TimeSpan.Zero);

    private static readonly Guid _agentKey = Guid.NewGuid();

    [Fact]
    public void Build_CollectorSendingWithAnAgentsKey_CountsAsThatVeyraAgent()
    {
        var flow = Flow(senders:
        [
            Sender("sdk", "orders-api", null, 120),
            Sender("collector", "sql-01", _agentKey, 30),
            Sender("collector", "web-01", Guid.NewGuid(), 50),
        ]);

        var senders = Build(flow).Senders;

        Assert.Equal(["sdk", "collector", "agent", "browser"], senders.Select(sender => sender.Kind));
        Assert.Equal(["orders-api"], senders[0].Names);
        Assert.Equal(["web-01"], senders[1].Names);
        // sql-02 is offline, so the agents are a caution even though Built in sends.
        Assert.Equal(("Veyra agents", "caution"), (senders[2].Label, senders[2].State));
        Assert.Equal(["Built in"], senders[2].Names);
        Assert.Equal((0, "unknown"), (senders[3].Count, senders[3].State));
        Assert.Equal(3, Build(flow).Figures.Senders);
    }

    [Fact]
    public void Build_TracesQueueAlmostFullAndRefusing_WarnsAndSaysWhy()
    {
        var flow = Flow(queues:
        [
            Queue(IngestSignal.Logs, queued: 10, capacity: 100),
            Queue(IngestSignal.Points, queued: 85, capacity: 100),
            Queue(IngestSignal.Spans, queued: 96, capacity: 100, refused: 42, droppedMinute: 120, droppedHour: 120),
        ]);

        var answer = Build(flow);

        Assert.Equal(["logs", "metrics", "traces"], answer.Queues.Select(queue => queue.Signal));
        Assert.Equal(["ok", "caution", "warning"], answer.Queues.Select(queue => queue.State));
        Assert.Equal((42L, "traces queue is full"), (answer.Figures.RefusedPerMinute, answer.Figures.RefusedReason));
        Assert.Equal((120L, "traces"), (answer.Figures.LostLastHour, answer.Figures.LostSignal));
    }

    [Fact]
    public void Build_QueuedRecordsAndWritePace_EstimateTheLag()
    {
        var flow = Flow(queues:
        [
            Queue(IngestSignal.Logs, queued: 1_000, capacity: 10_000, outPerSecond: 500, writeSeconds: 0.2),
            Queue(IngestSignal.Points, queued: 0, capacity: 10_000, outPerSecond: 100, writeSeconds: 0.1),
            Queue(IngestSignal.Spans, queued: 0, capacity: 10_000),
        ]);

        var figures = Build(flow).Figures;

        Assert.Equal(2.2, figures.LagSeconds!.Value, 3);
        Assert.Equal(600, figures.StoredPerSecond);
        Assert.Equal(150, figures.AverageBatch);
    }

    [Fact]
    public void Build_NoWrites_HasNoLagOrBatch()
    {
        var figures = Build(Flow()).Figures;

        Assert.Equal((null, null, null), (figures.LagSeconds, figures.AverageBatch, figures.RefusedReason));
    }

    [Fact]
    public void Build_Work_UnknownBeforeItsFirstRunAndCautionWhenFailedOrOverdue()
    {
        var runs = new[]
        {
            new BackgroundRun(
                "alert-evaluation",
                "Alert evaluation",
                TimeSpan.FromSeconds(30),
                _now.AddSeconds(-4),
                true),
            new BackgroundRun(
                "notification-delivery",
                "Outbox delivery",
                TimeSpan.FromSeconds(5),
                _now.AddSeconds(-2),
                false,
                "1 retrying",
                new Dictionary<string, long> { ["pending"] = 3, ["retrying"] = 1 }),
            new BackgroundRun("issue-tracking", "Issue tracking", TimeSpan.FromSeconds(15), _now.AddMinutes(-5), true),
        };

        var answer = Build(Flow(), runs);
        var work = answer.Work.ToDictionary(one => one.Id);

        Assert.Equal(("every 30 s", "ok"), (work["alert-evaluation"].Schedule, work["alert-evaluation"].State));
        var delivery = work["notification-delivery"];
        Assert.Equal(("1 retrying", "caution"), (delivery.Detail, delivery.State));
        Assert.Equal(("overdue", "caution"), (work["issue-tracking"].Detail, work["issue-tracking"].State));
        var maintenance = work["storage-maintenance"];
        Assert.Equal(("hourly", null, "unknown"), (maintenance.Schedule, maintenance.LastRunAt, maintenance.State));
        var agents = work["agent-supervision"];
        Assert.Equal(("1 of 2 connected", "caution"), (agents.Detail, agents.State));
        var consumers = answer.Consumers;
        Assert.Equal(
            (3L, 1L, 30d),
            (consumers.PendingNotifications, consumers.RetryingNotifications, consumers.EvaluationSeconds));
    }

    [Fact]
    public void Build_Alerts_CountsOnlyTheOpenOnes()
    {
        var alerts = new[]
        {
            Alert(AlertSeverity.Critical, resolved: null),
            Alert(AlertSeverity.Warning, resolved: null),
            Alert(AlertSeverity.Critical, resolved: _now.AddMinutes(-1)),
        };

        var consumers = DataFlowBuilder.Build(
            Flow(), new Dictionary<Guid, string>(), [], _logs, _metrics, _sizes, alerts, 7, [], null).Consumers;

        Assert.Equal((2, 1, 7), (consumers.OpenAlerts, consumers.OpenCriticals, consumers.LiveStreams));
    }

    [Fact]
    public void Build_Storage_NamesEachStoreWithItsSizeAndRetention()
    {
        var storage = Build(Flow()).Storage;

        Assert.Equal(("veyra", 96L), (storage.Database, storage.UsedBytes));
        Assert.Equal(
            [
                ("logs", 41L, 14, "daily partitions"),
                ("metrics", 18L, 30, "18.2k series"),
                ("traces", 22L, 7, "spans and job runs"),
            ],
            storage.Stores.Select(store => (store.Signal, store.UsedBytes!.Value, store.RetentionDays, store.Detail)));
    }

    [Fact]
    public void Describe_KestrelEndpoints_NamesTheOtlpPorts()
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Kestrel:Endpoints:OtlpHttp:Url"] = "http://+:4318",
                ["Kestrel:Endpoints:OtlpGrpc:Url"] = "http://localhost:4317/",
            })
            .Build();

        Assert.Equal("HTTP 4318 · gRPC 4317", OtlpEndpoints.Describe(configuration));
        Assert.Null(OtlpEndpoints.Describe(new ConfigurationBuilder().Build()));
    }

    [Fact]
    public void Ran_SameWorkTwice_KeepsItsLatestRunInFirstRunOrder()
    {
        var board = new BackgroundWorkBoard();
        board.Ran(new BackgroundRun("a", "A", TimeSpan.FromSeconds(5), _now, true));
        board.Ran(new BackgroundRun("b", "B", TimeSpan.FromSeconds(5), _now, true));

        board.Ran(new BackgroundRun("a", "A", TimeSpan.FromSeconds(5), _now.AddSeconds(5), false));

        Assert.Equal([("a", false), ("b", true)], board.List().Select(run => (run.Id, run.Succeeded)));
    }

    private static readonly LogStorageUsage _logs = new(41, null, 14, null);

    private static readonly MetricStorageUsage _metrics = new(18_200, 100_000, 1_900, 18, 30);

    private static readonly StorageSizes _sizes = new("veyra", 96, 22, 7);

    private static DataFlowResponse Build(IngestionFlowSnapshot flow, IReadOnlyList<BackgroundRun>? runs = null) =>
        DataFlowBuilder.Build(
            flow,
            new Dictionary<Guid, string> { [_agentKey] = "Built in" },
            [
                new AgentStatus("Built in", "Online", _now, "0.140"),
                new AgentStatus("sql-02", "Offline", _now.AddHours(-1), "0.140"),
            ],
            _logs,
            _metrics,
            _sizes,
            [],
            0,
            runs ?? [],
            "HTTP 4318 · gRPC 4317");

    private static IngestionFlowSnapshot Flow(
        IReadOnlyList<SenderFlow>? senders = null,
        IReadOnlyList<QueueFlow>? queues = null) =>
        new(
            _now,
            _now.AddHours(-2),
            senders ?? [],
            queues ??
            [
                Queue(IngestSignal.Logs, 0, 100),
                Queue(IngestSignal.Points, 0, 100),
                Queue(IngestSignal.Spans, 0, 100),
            ],
            0,
            3,
            10_000);

    private static SenderFlow Sender(string kind, string name, Guid? key, long records) =>
        new(kind, name, key, [IngestSignal.Logs], records / 600d, records, 0, _now);

    private static QueueFlow Queue(
        IngestSignal signal,
        int queued,
        int capacity,
        long refused = 0,
        long droppedMinute = 0,
        long droppedHour = 0,
        double outPerSecond = 0,
        double? writeSeconds = null) =>
        new(
            signal,
            queued,
            capacity,
            outPerSecond,
            outPerSecond,
            refused,
            droppedMinute,
            droppedHour,
            writeSeconds is null ? 0 : 2,
            writeSeconds is null ? 0 : (long)outPerSecond,
            writeSeconds);

    private static AlertState Alert(AlertSeverity severity, DateTimeOffset? resolved) =>
        new(
            Guid.NewGuid(),
            "error-rate",
            "production",
            AlertSubject.Service("orders-api"),
            severity,
            0.1,
            0.1,
            0.05,
            TimeSpan.FromMinutes(5),
            _now.AddMinutes(-10),
            _now,
            resolved);
}
