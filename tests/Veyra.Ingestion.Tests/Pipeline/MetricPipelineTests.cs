using Microsoft.Extensions.Options;
using OpenTelemetry.Proto.Metrics.V1;
using Veyra.Core.Agents;
using Veyra.Core.Security;
using Veyra.Core.Telemetry;
using Veyra.Ingestion.Otlp;
using Veyra.Ingestion.Pipeline;
using Veyra.Ingestion.Tests.Otlp;
using Veyra.Testing;
using static Veyra.Ingestion.Tests.Otlp.OtlpMetricRequests;

namespace Veyra.Ingestion.Tests.Pipeline;

public class MetricPipelineTests
{
    private static readonly IngestionKeyCheck _anyEnvironment = new(true, Guid.NewGuid(), null);

    [Fact]
    public void Accept_KeyForAllEnvironments_QueuesEveryPoint()
    {
        var queue = Queue(capacity: 10);

        var result = new MetricPipeline(queue, TimeProvider.System).Accept(
            Metrics(ServiceResource("api"), Gauge("a", 1), Counter("b", 2)),
            _anyEnvironment);

        Assert.Equal(new IngestResult(2, 0, null, QueueFull: false), result);
        Assert.Equal(2, queue.Queued);
    }

    [Fact]
    public void Accept_KeyLimitedToOtherEnvironment_RefusesItsPointsWithAReason()
    {
        var queue = Queue(capacity: 10);
        var stagingOnly = new IngestionKeyCheck(true, Guid.NewGuid(), ["staging"]);

        var result = new MetricPipeline(queue, TimeProvider.System).Accept(
            Metrics(ServiceResource("api"), Gauge("a", 1)),
            stagingOnly);

        Assert.Equal((0, 1), (result.Accepted, result.Rejected));
        Assert.Contains("production", result.RejectionReason, StringComparison.Ordinal);
    }

    [Fact]
    public void Accept_UnsupportedKinds_AreCountedAsRefusedNextToTheAcceptedOnes()
    {
        var result = new MetricPipeline(Queue(capacity: 10), TimeProvider.System).Accept(
            Metrics(ServiceResource("api"), Gauge("a", 1), Durations("d", AggregationTemporality.Delta)),
            _anyEnvironment);

        Assert.Equal((1, 1), (result.Accepted, result.Rejected));
        Assert.Equal(OtlpMetricMapper.UnsupportedReason, result.RejectionReason);
    }

    [Fact]
    public void Accept_QueueFull_QueuesNothingAndSaysSo()
    {
        var queue = Queue(capacity: 1);

        var result = new MetricPipeline(queue, TimeProvider.System).Accept(
            Metrics(ServiceResource("api"), Gauge("a", 1), Gauge("b", 2)),
            _anyEnvironment);

        Assert.True(result.QueueFull);
        Assert.Equal(0, queue.Queued);
    }

    [Fact]
    public void Accept_AgentsOwnCpuAndMemory_GoesToItsUsageAndIsNotStored()
    {
        // The agent's cost is Veyra's plumbing (VEY-135, ADR 0077): it shows on its card, never as a service.
        var queue = Queue(capacity: 10);
        var usage = new RecordedUsage();

        var result = new MetricPipeline(queue, TimeProvider.System, usage: usage).Accept(
            Metrics(
                AgentResource(),
                Counter(AgentTelemetry.OwnCpuMetric, 3),
                Gauge(AgentTelemetry.OwnMemoryMetric, 120),
                Gauge("otelcol_exporter_queue_size", 1)),
            _anyEnvironment);

        Assert.Equal(new IngestResult(3, 0, null, QueueFull: false), result);
        Assert.Equal(1, queue.Queued);
        Assert.Equal(
            [(_anyEnvironment.KeyId!.Value, AgentTelemetry.OwnCpuMetric, 3d), (_anyEnvironment.KeyId!.Value, AgentTelemetry.OwnMemoryMetric, 120d)],
            usage.Samples.Select(one => (one.KeyId, one.Metric, one.Value)));
    }

    [Fact]
    public void Accept_CollectorNotRunByVeyra_KeepsItsOwnFiguresStored()
    {
        // Someone's own Collector, sending its own telemetry with an ordinary key, is not a Veyra agent.
        var queue = Queue(capacity: 10);
        var usage = new RecordedUsage();

        new MetricPipeline(queue, TimeProvider.System, usage: usage).Accept(
            Metrics(ServiceResource(AgentTelemetry.Service), Counter(AgentTelemetry.OwnCpuMetric, 3)),
            _anyEnvironment);

        Assert.Equal(1, queue.Queued);
        Assert.Empty(usage.Samples);
    }

    [Fact]
    public void Accept_SameNamesFromAnotherService_AreStoredAsUsual()
    {
        var queue = Queue(capacity: 10);
        var usage = new RecordedUsage();

        new MetricPipeline(queue, TimeProvider.System, usage: usage).Accept(
            Metrics(ServiceResource("my-collector"), Counter(AgentTelemetry.OwnCpuMetric, 3)),
            _anyEnvironment);

        Assert.Equal(1, queue.Queued);
        Assert.Empty(usage.Samples);
    }

    private sealed class RecordedUsage : IAgentUsage
    {
        public List<(Guid KeyId, string Metric, DateTimeOffset At, double Value)> Samples { get; } = [];

        public void Record(Guid keyId, string metric, DateTimeOffset? start, DateTimeOffset timestamp, double value) =>
            Samples.Add((keyId, metric, timestamp, value));
    }

    private static OpenTelemetry.Proto.Common.V1.KeyValue[] AgentResource() =>
        [.. ServiceResource(AgentTelemetry.Service), OtlpRequests.Attribute(AgentTelemetry.AgentMarker, "true")];

    private static MetricQueue Queue(int capacity) =>
        new(new TestOptionsMonitor<IngestionOptions>(new IngestionOptions { MaxMetricQueueLength = capacity }));
}
