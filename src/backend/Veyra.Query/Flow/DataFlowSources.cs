using Veyra.Core.Agents;
using Veyra.Core.Alerts;
using Veyra.Core.Flow;
using Veyra.Core.Metrics;
using Veyra.Core.Telemetry;
using Veyra.Core.Topology;
using Veyra.Query.Streams;

namespace Veyra.Query.Flow;

/// <summary>Where the Data flow screen's figures come from (ADR 0045).</summary>
/// <param name="Flow">The ingestion's own figures.</param>
/// <param name="AgentReads">The agents' keys.</param>
/// <param name="Agents">The agents and how they stand.</param>
/// <param name="Logs">The logs' size.</param>
/// <param name="Metrics">The metrics' size.</param>
/// <param name="Sizes">The database's and the traces' sizes.</param>
/// <param name="Alerts">The alerts.</param>
/// <param name="Live">The live streams.</param>
/// <param name="Work">The background work's runs.</param>
/// <param name="Endpoints">The OTLP ports in words, or null.</param>
internal sealed record DataFlowSources(
    IIngestionFlow Flow,
    IAgentReads AgentReads,
    IAgentStatuses Agents,
    ILogStorageUsage Logs,
    IMetricSearch Metrics,
    IStorageSizes Sizes,
    IAlertStates Alerts,
    LiveTelemetryHub Live,
    IBackgroundWork Work,
    string? Endpoints);
