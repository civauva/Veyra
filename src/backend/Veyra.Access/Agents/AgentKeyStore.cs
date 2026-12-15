using Npgsql;
using NpgsqlTypes;

namespace Veyra.Access.Agents;

/// <summary>Agent keys in <c>access.agent_key</c>, by their hash only (ADR 0084).</summary>
/// <param name="dataSource">The database.</param>
internal sealed class AgentKeyStore(NpgsqlDataSource dataSource)
{
    private const string _columns =
        "id, name, team_id, show_sql_text, show_log_bodies, show_request_details, show_source_code, "
        + "allowed_networks, expires_at, display_prefix, created_at, created_by, last_used_at, revoked_at";

    /// <summary>Stores a new key.</summary>
    /// <param name="key">The key.</param>
    /// <param name="hash">The SHA-256 hash of its secret.</param>
    /// <param name="cancellationToken">Stops the write.</param>
    /// <returns>A task that ends once it is stored.</returns>
    public async Task InsertAsync(AgentKey key, byte[] hash, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(key);

        await using var command = dataSource.CreateCommand(
            $"""
            INSERT INTO access.agent_key ({_columns}, key_hash)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NULL, NULL, $13)
            """);

        command.Parameters.AddWithValue(key.Id);
        command.Parameters.AddWithValue(key.Name);
        command.Parameters.AddWithValue(key.TeamId);
        command.Parameters.AddWithValue(key.ShowSqlText);
        command.Parameters.AddWithValue(key.ShowLogBodies);
        command.Parameters.AddWithValue(key.ShowRequestDetails);
        command.Parameters.AddWithValue(key.ShowSourceCode);
        command.Parameters.AddWithValue(NpgsqlDbType.Array | NpgsqlDbType.Text, key.AllowedNetworks.ToArray());
        command.Parameters.AddWithValue(key.ExpiresAt);
        command.Parameters.AddWithValue(key.DisplayPrefix);
        command.Parameters.AddWithValue(key.CreatedAt);
        command.Parameters.AddWithValue(key.CreatedBy);
        command.Parameters.AddWithValue(hash);

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    /// <summary>Every key, newest first, revoked and expired ones too.</summary>
    /// <param name="cancellationToken">Stops the read.</param>
    /// <returns>The keys.</returns>
    public async Task<IReadOnlyList<AgentKey>> ListAsync(CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            $"SELECT {_columns} FROM access.agent_key ORDER BY created_at DESC, id");

        return await ReadAsync(command, cancellationToken);
    }

    /// <summary>The key whose secret has this hash.</summary>
    /// <param name="hash">The hash of the presented secret.</param>
    /// <param name="cancellationToken">Stops the read.</param>
    /// <returns>The key, or null when no key has it.</returns>
    public async Task<AgentKey?> FindByHashAsync(byte[] hash, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            $"SELECT {_columns} FROM access.agent_key WHERE key_hash = $1");
        command.Parameters.AddWithValue(hash);

        return (await ReadAsync(command, cancellationToken)).SingleOrDefault();
    }

    /// <summary>Revokes a key that holds.</summary>
    /// <param name="id">The key.</param>
    /// <param name="at">When.</param>
    /// <param name="cancellationToken">Stops the write.</param>
    /// <returns>The key as revoked, or null when there is none or it was revoked already.</returns>
    public async Task<AgentKey?> RevokeAsync(Guid id, DateTimeOffset at, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            $"""
            UPDATE access.agent_key SET revoked_at = $2
            WHERE id = $1 AND revoked_at IS NULL
            RETURNING {_columns}
            """);
        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue(at);

        return (await ReadAsync(command, cancellationToken)).SingleOrDefault();
    }

    /// <summary>Notes that a key was used, at most once a minute so busy agents do not write on every call.</summary>
    /// <param name="id">The key.</param>
    /// <param name="at">When.</param>
    /// <param name="cancellationToken">Stops the write.</param>
    /// <returns>A task that ends once it is noted.</returns>
    public async Task TouchAsync(Guid id, DateTimeOffset at, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            UPDATE access.agent_key SET last_used_at = $2
            WHERE id = $1 AND (last_used_at IS NULL OR last_used_at < $2 - interval '1 minute')
            """);
        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue(at);

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    private static async Task<IReadOnlyList<AgentKey>> ReadAsync(
        NpgsqlCommand command,
        CancellationToken cancellationToken)
    {
        var keys = new List<AgentKey>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        while (await reader.ReadAsync(cancellationToken))
        {
            keys.Add(new AgentKey(
                reader.GetGuid(0),
                reader.GetString(1),
                reader.GetGuid(2),
                reader.GetBoolean(3),
                reader.GetBoolean(4),
                reader.GetBoolean(5),
                reader.GetBoolean(6),
                reader.GetFieldValue<string[]>(7),
                reader.GetFieldValue<DateTimeOffset>(8),
                reader.GetString(9),
                reader.GetFieldValue<DateTimeOffset>(10),
                reader.GetGuid(11),
                reader.IsDBNull(12) ? null : reader.GetFieldValue<DateTimeOffset>(12),
                reader.IsDBNull(13) ? null : reader.GetFieldValue<DateTimeOffset>(13)));
        }

        return keys;
    }
}
