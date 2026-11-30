namespace Veyra.Core.Topology;

/// <summary>
/// Which agent reads which database server (VEY-125, ADR 0043). The Agents module implements it; the Query module
/// draws it on the topology.
/// </summary>
public interface IAgentReads
{
    /// <summary>Lists every database server an agent reads.</summary>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The reads.</returns>
    Task<IReadOnlyList<AgentRead>> ListAsync(CancellationToken cancellationToken);

    /// <summary>
    /// Names each agent by its ingestion key, so the Data flow screen tells a Veyra agent from another Collector
    /// (ADR 0045).
    /// </summary>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>Each installed agent's name by its key.</returns>
    Task<IReadOnlyDictionary<Guid, string>> KeysAsync(CancellationToken cancellationToken);
}
