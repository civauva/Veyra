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
}
