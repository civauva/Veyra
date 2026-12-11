using Veyra.Core.Agents;

namespace Veyra.Ingestion.Pipeline;

/// <summary>
/// Drops what agents cost. Stands in when no module runs agents, so ingestion runs on its own; the host's Agents module
/// replaces it (ADR 0077).
/// </summary>
internal sealed class NoAgentUsage : IAgentUsage
{
    /// <inheritdoc />
    public void Record(Guid keyId, string metric, DateTimeOffset? start, DateTimeOffset timestamp, double value)
    {
    }
}
