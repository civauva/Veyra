using Veyra.Agents.PostgresServers;
using Veyra.Agents.SqlServers;
using Veyra.Core.Topology;

namespace Veyra.Agents.Agents;

/// <summary>
/// Which agent reads which database server, for the topology (VEY-125, ADR 0043): a SQL Server's or PostgreSQL
/// server's agent, with the machine the agent reported it runs on and the address and instance it reaches (ADR 0068).
/// Passwords are never read out.
/// </summary>
/// <param name="agents">The agents.</param>
/// <param name="sqlServers">The SQL Servers.</param>
/// <param name="postgresServers">The PostgreSQL servers.</param>
internal sealed class AgentReads(
    AgentStore agents,
    SqlServerStore sqlServers,
    PostgresServerStore postgresServers) : IAgentReads
{
    /// <inheritdoc />
    public async Task<IReadOnlyDictionary<Guid, string>> KeysAsync(CancellationToken cancellationToken) =>
        (await agents.ListAsync(cancellationToken))
            .Where(agent => agent.IngestionKeyId is not null)
            .ToDictionary(agent => agent.IngestionKeyId!.Value, agent => agent.Name);

    /// <inheritdoc />
    public async Task<IReadOnlyList<AgentRead>> ListAsync(CancellationToken cancellationToken)
    {
        var byId = (await agents.ListAsync(cancellationToken)).ToDictionary(agent => agent.Id);
        var reads = new List<AgentRead>();

        foreach (var (server, _) in await sqlServers.ListAsync(cancellationToken))
        {
            if (byId.TryGetValue(server.AgentId, out var agent))
            {
                reads.Add(new AgentRead(
                    agent.Name,
                    agent.Report.HostName,
                    "microsoft.sql_server",
                    server.Name,
                    server.Environment,
                    server.Address,
                    server.Instance));
            }
        }

        foreach (var (server, _) in await postgresServers.ListAsync(cancellationToken))
        {
            if (byId.TryGetValue(server.AgentId, out var agent))
            {
                reads.Add(new AgentRead(
                    agent.Name,
                    agent.Report.HostName,
                    "postgresql",
                    server.Name,
                    server.Environment,
                    server.Address));
            }
        }

        return reads;
    }
}
