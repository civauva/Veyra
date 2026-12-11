namespace Veyra.Core.Agents;

/// <summary>
/// Takes what a Veyra agent's Collector costs on its machine: its CPU time and resident memory, as the agent sends them
/// with its own key (ADR 0077). The Ingestion module hands each such point to it instead of storing it; the Agents
/// module implements it and shows the figures on the agent's card, so neither references the other.
/// </summary>
/// <remarks>
/// Ingestion calls it while it answers an OTLP request, so it must not block or do I/O.
/// </remarks>
public interface IAgentUsage
{
    /// <summary>Records one point of the agent's own usage.</summary>
    /// <param name="keyId">The ingestion key the agent sent it with, which tells the agent.</param>
    /// <param name="metric">
    /// <see cref="Telemetry.AgentTelemetry.OwnCpuMetric"/> or <see cref="Telemetry.AgentTelemetry.OwnMemoryMetric"/>.
    /// </param>
    /// <param name="start">
    /// When the Collector started counting its CPU time; a new start means it was started again. Null when not sent.
    /// </param>
    /// <param name="timestamp">When the agent measured it.</param>
    /// <param name="value">The value: seconds of CPU since the Collector started, or bytes of memory.</param>
    void Record(Guid keyId, string metric, DateTimeOffset? start, DateTimeOffset timestamp, double value);
}
