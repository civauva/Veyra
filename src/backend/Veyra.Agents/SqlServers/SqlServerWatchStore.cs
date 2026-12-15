using Npgsql;

namespace Veyra.Agents.SqlServers;

/// <summary>Reads and writes the watches on SQL Servers (ADR 0085), in <c>agents.sql_server_watch</c>.</summary>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
internal sealed class SqlServerWatchStore(NpgsqlDataSource dataSource)
{
    /// <summary>Stores a server's watch, replacing the one it had.</summary>
    /// <param name="watch">The watch.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>A task that completes when it is stored.</returns>
    public async Task SaveAsync(SqlServerWatch watch, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(watch);

        await using var command = dataSource.CreateCommand(
            """
            INSERT INTO agents.sql_server_watch (server_id, started_at, started_by, until)
            VALUES ($1, $2, $3, $4)
            ON CONFLICT (server_id) DO UPDATE
            SET started_at = excluded.started_at, started_by = excluded.started_by, until = excluded.until
            """);
        command.Parameters.AddWithValue(watch.ServerId);
        command.Parameters.AddWithValue(watch.StartedAt);
        command.Parameters.AddWithValue(watch.StartedBy);
        command.Parameters.AddWithValue(watch.Until);

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    /// <summary>Removes a server's watch.</summary>
    /// <param name="serverId">The server.</param>
    /// <param name="cancellationToken">Cancels the delete.</param>
    /// <returns>True when it had one.</returns>
    public async Task<bool> RemoveAsync(Guid serverId, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand("DELETE FROM agents.sql_server_watch WHERE server_id = $1");
        command.Parameters.AddWithValue(serverId);

        return await command.ExecuteNonQueryAsync(cancellationToken) > 0;
    }

    /// <summary>A server's watch, running or ended.</summary>
    /// <param name="serverId">The server.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The watch, or <see langword="null"/> when it never had one or it was stopped.</returns>
    public async Task<SqlServerWatch?> FindAsync(Guid serverId, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            "SELECT server_id, started_at, started_by, until FROM agents.sql_server_watch WHERE server_id = $1");
        command.Parameters.AddWithValue(serverId);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        return await reader.ReadAsync(cancellationToken)
            ? new SqlServerWatch(
                reader.GetGuid(0),
                reader.GetFieldValue<DateTimeOffset>(1),
                reader.GetString(2),
                reader.GetFieldValue<DateTimeOffset>(3))
            : null;
    }

    /// <summary>The servers of one agent watched at a moment, for its configuration.</summary>
    /// <param name="agentId">The agent.</param>
    /// <param name="now">The moment.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The servers' IDs.</returns>
    public async Task<IReadOnlySet<Guid>> WatchedAsync(
        Guid agentId,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            SELECT w.server_id FROM agents.sql_server_watch AS w
            JOIN agents.sql_server AS s ON s.id = w.server_id
            WHERE s.agent_id = $1 AND w.until > $2
            """);
        command.Parameters.AddWithValue(agentId);
        command.Parameters.AddWithValue(now);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var watched = new HashSet<Guid>();

        while (await reader.ReadAsync(cancellationToken))
        {
            watched.Add(reader.GetGuid(0));
        }

        return watched;
    }
}
