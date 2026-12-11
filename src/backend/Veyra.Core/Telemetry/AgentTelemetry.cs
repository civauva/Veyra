namespace Veyra.Core.Telemetry;

/// <summary>
/// What tells the Veyra agent's own telemetry apart from what it reads (ADR 0019, ADR 0032). The agent, the upstream
/// OpenTelemetry Collector, sends its own logs to Veyra under its own service name. They are Veyra's plumbing: the
/// Simple view of Logs leaves them out, and Veyra watches them so people do not have to.
/// </summary>
public static class AgentTelemetry
{
    /// <summary>The service name the official Collector build gives its own logs.</summary>
    public const string Service = "otelcol-contrib";

    /// <summary>
    /// The Collector's own CPU time, in seconds since it started. The agent sends it with its own key, and Veyra shows
    /// it on the agent's card rather than storing it (ADR 0077).
    /// </summary>
    public const string OwnCpuMetric = "otelcol_process_cpu_seconds";

    /// <summary>The Collector's own resident memory, in bytes, sent and shown as <see cref="OwnCpuMetric"/> is.</summary>
    public const string OwnMemoryMetric = "otelcol_process_memory_rss";

    /// <summary>
    /// The resource attribute, set to <c>true</c>, that Veyra's configuration gives an agent's own telemetry. Only
    /// marked CPU and memory go to the agent's card: another Collector sending its own figures keeps them stored.
    /// </summary>
    public const string AgentMarker = "veyra.agent";
}
