using OpenTelemetry.Proto.Collector.Metrics.V1;
using Veyra.Core.Agents;
using Veyra.Core.Metrics;
using Veyra.Core.Security;
using Veyra.Core.Telemetry;
using Veyra.Ingestion.Flow;
using Veyra.Ingestion.Otlp;

namespace Veyra.Ingestion.Pipeline;

/// <summary>
/// The part of metrics ingestion that both OTLP transports share: map the request, apply the key's environment limit,
/// and queue the result.
/// </summary>
/// <param name="queue">The bounded queue to the metric writer.</param>
/// <param name="clock">The clock for points that carry no time.</param>
/// <param name="flow">Counts what the queue accepted or refused, by sender (ADR 0045).</param>
/// <param name="usage">Takes what Veyra's agents cost on their machines, instead of storing it (ADR 0077).</param>
internal sealed class MetricPipeline(
    MetricQueue queue,
    TimeProvider clock,
    IngestionFlow? flow = null,
    IAgentUsage? usage = null)
{
    /// <summary>Accepts the points of one request from a sender whose key was already checked.</summary>
    /// <param name="request">The decoded OTLP request.</param>
    /// <param name="key">The result of checking the sender's ingestion key. It must be valid.</param>
    /// <returns>How many points were queued or refused, or that Veyra is too busy right now.</returns>
    public IngestResult Accept(ExportMetricsServiceRequest request, IngestionKeyCheck key)
    {
        ArgumentNullException.ThrowIfNull(key);

        var mapped = OtlpMetricMapper.Map(request, clock.GetUtcNow());
        var (accepted, taken) = TakeAgentUsage(mapped.Points, key);
        var reasons = new List<string>();

        if (mapped.RefusalReason is { } unsupported)
        {
            reasons.Add(unsupported);
        }

        if (key.AllowedEnvironments is { } allowed)
        {
            var kept = new List<MetricPoint>(accepted.Count);
            var refused = new SortedSet<string>(StringComparer.Ordinal);

            foreach (var point in accepted)
            {
                if (point.Environment is not null && allowed.Contains(point.Environment))
                {
                    kept.Add(point);
                }
                else
                {
                    refused.Add(point.Environment ?? "(none)");
                }
            }

            if (refused.Count > 0)
            {
                reasons.Add($"This ingestion key may not send data for environment {string.Join(", ", refused)}.");
            }

            accepted = kept;
        }

        if (!queue.TryEnqueue(accepted))
        {
            flow?.Refused(IngestSignal.Points, key, accepted, Origin);

            return new IngestResult(0, 0, null, QueueFull: true);
        }

        flow?.Accepted(IngestSignal.Points, key, accepted, Origin);

        var rejected = mapped.Refused + (mapped.Points.Count - taken - accepted.Count);

        return new IngestResult(
            accepted.Count + taken,
            rejected,
            reasons.Count > 0 ? string.Join(" ", reasons) : null,
            QueueFull: false);
    }

    // A Veyra agent's own CPU and memory go to its card, not to storage: stored, they would make the agent a service of
    // its own on every list (ADR 0077). Only points Veyra's configuration marked as an agent's are taken: another
    // Collector's points of the same names stay stored.
    private (IReadOnlyList<MetricPoint> Others, int Taken) TakeAgentUsage(
        IReadOnlyList<MetricPoint> points,
        IngestionKeyCheck key)
    {
        if (usage is null || key.FromBrowser || key.KeyId is not { } keyId)
        {
            return (points, 0);
        }

        var rest = new List<MetricPoint>(points.Count);

        foreach (var point in points)
        {
            if (IsAgentUsage(point) && point.Value is { } value)
            {
                usage.Record(keyId, point.Name, point.StartTimestamp, point.Timestamp, value);
            }
            else
            {
                rest.Add(point);
            }
        }

        return (rest, points.Count - rest.Count);
    }

    private static bool IsAgentUsage(MetricPoint point) =>
        string.Equals(point.ServiceName, AgentTelemetry.Service, StringComparison.Ordinal)
        && point.ResourceAttributes.TryGetValue(AgentTelemetry.AgentMarker, out var marker)
        && string.Equals(marker, "true", StringComparison.Ordinal)
        && (string.Equals(point.Name, AgentTelemetry.OwnCpuMetric, StringComparison.Ordinal)
            || string.Equals(point.Name, AgentTelemetry.OwnMemoryMetric, StringComparison.Ordinal));

    private static (string, string?, IReadOnlyDictionary<string, string>) Origin(MetricPoint point) =>
        (point.ServiceName ?? "unknown_service", point.HostName, point.ResourceAttributes);
}
