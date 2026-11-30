using Microsoft.Extensions.Time.Testing;
using Veyra.Core.Security;
using Veyra.Core.Telemetry;
using Veyra.Ingestion.Flow;
using Veyra.Ingestion.Pipeline;
using Veyra.Testing;

namespace Veyra.Ingestion.Tests.Flow;

/// <summary>The ingestion's own figures for the Data flow screen (VEY-125, ADR 0045).</summary>
public sealed class IngestionFlowTests
{
    private static readonly IReadOnlyDictionary<string, string> _sdk =
        new Dictionary<string, string> { [IngestionFlow.SdkAttribute] = "opentelemetry" };

    private static readonly IReadOnlyDictionary<string, string> _noSdk = new Dictionary<string, string>();

    private static readonly IngestionKeyCheck _key = new(true, Guid.NewGuid(), null);

    private readonly FakeTimeProvider _clock = new(new DateTimeOffset(2026, 11, 30, 10, 0, 0, TimeSpan.Zero));

    private readonly TestOptionsMonitor<IngestionOptions> _options = new(new IngestionOptions
    {
        MaxQueueLength = 100,
        MaxSpanQueueLength = 200,
        MaxMetricQueueLength = 300,
    });

    [Fact]
    public void Accepted_SdkServiceAndCollectorHost_NamesEachSenderByItsResource()
    {
        var flow = Flow(out _);

        flow.Accepted(
            IngestSignal.Logs,
            _key,
            [Record("orders-api", "web-01", _sdk), Record("orders-api", "web-01", _sdk), Record("x", "db-01", _noSdk)],
            Origin);

        var senders = flow.Snapshot().Senders;
        Assert.Equal(2, senders.Count);
        Assert.Equal(("sdk", "orders-api", 2L, 0.2), Figures(senders[0]));
        Assert.Equal(("collector", "db-01", 1L, 0.1), Figures(senders[1]));
        Assert.Equal(_key.KeyId, senders[0].Key);
        Assert.Equal([IngestSignal.Logs], senders[0].Signals);
    }

    [Fact]
    public void Accepted_FromTheBrowserEndpoint_CountsABrowserApp()
    {
        var flow = Flow(out _);
        var browser = new IngestionKeyCheck(true, Guid.NewGuid(), ["production"]) { FromBrowser = true };

        flow.Accepted(IngestSignal.Spans, browser, [Record("shop-web", null, _sdk)], Origin);

        var sender = Assert.Single(flow.Snapshot().Senders);
        Assert.Equal(("browser", "shop-web"), (sender.Kind, sender.Name));
    }

    [Fact]
    public void Refused_FullQueue_CountsTheRequestAndItsRecordsAsDropped()
    {
        var flow = Flow(out _);

        flow.Refused(
            IngestSignal.Spans,
            _key,
            [Record("orders-api", null, _sdk), Record("orders-api", null, _sdk)],
            Origin);

        var snapshot = flow.Snapshot();
        var spans = snapshot.Queues.Single(queue => queue.Signal == IngestSignal.Spans);
        Assert.Equal(
            (1L, 2L, 2L, 0d),
            (spans.RefusedLastMinute, spans.DroppedLastMinute, spans.DroppedLastHour, spans.InPerSecond));
        Assert.Equal(1L, Assert.Single(snapshot.Senders).RefusedLastMinute);
    }

    [Fact]
    public void Snapshot_AsTimePasses_RatesFadeAfterTenSecondsAndDropsAfterAnHour()
    {
        var flow = Flow(out _);
        flow.Accepted(IngestSignal.Logs, _key, [Record("orders-api", null, _sdk)], Origin);
        flow.Refused(IngestSignal.Logs, _key, [Record("orders-api", null, _sdk)], Origin);
        flow.KeyRefused();

        _clock.Advance(TimeSpan.FromSeconds(30));
        var later = flow.Snapshot();
        var logs = later.Queues.Single(queue => queue.Signal == IngestSignal.Logs);
        Assert.Equal((0d, 1L, 1L), (logs.InPerSecond, logs.DroppedLastHour, later.KeysRefusedLastHour));
        Assert.Equal(0, later.Senders[0].PerSecond);

        _clock.Advance(TimeSpan.FromMinutes(11));
        Assert.Empty(flow.Snapshot().Senders);

        _clock.Advance(TimeSpan.FromHours(1));
        var hourLater = flow.Snapshot();
        Assert.Equal(0L, hourLater.Queues.Single(queue => queue.Signal == IngestSignal.Logs).DroppedLastHour);
        Assert.Equal(0L, hourLater.KeysRefusedLastHour);
    }

    [Fact]
    public void Stored_Batches_GiveTheWritersPaceAndAverageWriteTime()
    {
        var flow = Flow(out _);

        flow.Stored(IngestSignal.Points, 400, TimeSpan.FromMilliseconds(100));
        flow.Stored(IngestSignal.Points, 600, TimeSpan.FromMilliseconds(300));

        var points = flow.Snapshot().Queues.Single(queue => queue.Signal == IngestSignal.Points);
        Assert.Equal((100d, 2L, 1_000L), (points.OutPerSecond, points.BatchesLastMinute, points.StoredLastMinute));
        Assert.Equal(0.2, points.WriteSeconds!.Value, 3);
    }

    [Fact]
    public void Snapshot_Queues_ShowWhatWaitsAndEachLimit()
    {
        var flow = Flow(out var logs);
        Assert.True(logs.TryEnqueue([Record("orders-api", null, _sdk).Log, Record("orders-api", null, _sdk).Log]));

        var queues = flow.Snapshot().Queues;

        Assert.Equal(
            [(IngestSignal.Logs, 2, 100), (IngestSignal.Spans, 0, 200), (IngestSignal.Points, 0, 300)],
            queues.Select(queue => (queue.Signal, queue.Queued, queue.Capacity)));
    }

    private IngestionFlow Flow(out LogQueue logs)
    {
        logs = new LogQueue(_options);

        return new IngestionFlow(logs, new SpanQueue(_options), new MetricQueue(_options), _clock);
    }

    private static (string, string, long, double) Figures(Core.Flow.SenderFlow sender) =>
        (sender.Kind, sender.Name, sender.RecordsLastTenMinutes, sender.PerSecond);

    private static (string, string?, IReadOnlyDictionary<string, string>) Origin(Sent sent) =>
        (sent.Service, sent.Host, sent.Resource);

    private static Sent Record(string service, string? host, IReadOnlyDictionary<string, string> resource) =>
        new(service, host, resource);

    private sealed record Sent(string Service, string? Host, IReadOnlyDictionary<string, string> Resource)
    {
        public LogRecord Log => new(
            DateTimeOffset.UnixEpoch,
            DateTimeOffset.UnixEpoch,
            LogSeverity.Information,
            null,
            "queued",
            Service,
            null,
            null,
            null,
            new Dictionary<string, string>(),
            new Dictionary<string, string>(Resource));
    }
}
