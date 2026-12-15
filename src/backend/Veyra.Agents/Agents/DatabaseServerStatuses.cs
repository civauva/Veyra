using Veyra.Agents.PostgresServers;
using Veyra.Agents.SqlServers;
using Veyra.Core.Agents;
using Veyra.Core.Telemetry;

namespace Veyra.Agents.Agents;

/// <summary>
/// Offers the state of every database server agents read to other modules (VEY-249), told as the Settings screen's
/// Database monitoring page tells it, so the alert that a server stopped reporting gives the same reason.
/// </summary>
/// <param name="overview">The servers with their states, as the Settings screen lists them.</param>
/// <param name="agents">Where agents are stored, for the machine each runs on and when it last connected.</param>
internal sealed class DatabaseServerStatuses(AgentsOverview overview, AgentStore agents) : IDatabaseServerStatuses
{
    /// <inheritdoc />
    public async Task<IReadOnlyList<DatabaseServerStatus>> ListAsync(CancellationToken cancellationToken)
    {
        var sql = await overview.ListSqlServersAsync(cancellationToken);
        var postgres = await overview.ListPostgresServersAsync(cancellationToken);

        if (sql.Count == 0 && postgres.Count == 0)
        {
            return [];
        }

        var byId = (await agents.ListAsync(cancellationToken)).ToDictionary(agent => agent.Id);

        DatabaseServerStatus Of(
            string engine,
            string name,
            Guid agentId,
            string agentName,
            SqlServerStatus status,
            DateTimeOffset changedAt,
            string environment)
        {
            var report = byId.GetValueOrDefault(agentId)?.Report;

            return new DatabaseServerStatus(
                TelemetryBlock.Database(engine, name),
                agentName,
                report?.HostName,
                report?.LastSeenAt,
                ReachOf(status.State),
                status.Detail,
                changedAt,
                environment);
        }

        return sql
            .Select(view => Of(
                SqlServerSignals.SqlServerEngine,
                view.Server.Name,
                view.Server.AgentId,
                view.AgentName,
                view.Status,
                view.Server.ChangedAt,
                view.Server.Environment))
            .Concat(postgres.Select(view => Of(
                PostgresServerStatuses.Engine,
                view.Server.Name,
                view.Server.AgentId,
                view.AgentName,
                view.Status,
                view.Server.ChangedAt,
                view.Server.Environment)))
            .ToList();
    }

    /// <summary>Says a server's state in the words other modules know.</summary>
    /// <param name="state">The state, as the Agents module tells it.</param>
    /// <returns>The same state.</returns>
    internal static DatabaseServerReach ReachOf(SqlServerState state) =>
        state switch
        {
            SqlServerState.Receiving => DatabaseServerReach.Receiving,
            SqlServerState.WaitingForData => DatabaseServerReach.WaitingForData,
            SqlServerState.AgentNotConnected => DatabaseServerReach.AgentNotConnected,
            SqlServerState.AgentOffline => DatabaseServerReach.AgentOffline,
            SqlServerState.ConfigurationFailed => DatabaseServerReach.ConfigurationFailed,
            SqlServerState.LoginFailed => DatabaseServerReach.LoginFailed,
            SqlServerState.Unreachable => DatabaseServerReach.Unreachable,
            SqlServerState.CertificateRejected => DatabaseServerReach.CertificateRejected,
            SqlServerState.GrantMissing => DatabaseServerReach.GrantMissing,
            _ => DatabaseServerReach.Failing,
        };
}
