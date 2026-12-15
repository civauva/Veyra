using Npgsql;

namespace Veyra.Mcp.Calls;

/// <summary>The calls AI agents made, in <c>mcp.agent_call</c> (ADR 0084).</summary>
/// <param name="dataSource">The database.</param>
internal sealed class AgentCallStore(NpgsqlDataSource dataSource)
{
    /// <summary>How long exactly what an agent got is kept.</summary>
    public static readonly TimeSpan AnswerDays = TimeSpan.FromDays(7);

    /// <summary>How long the rest of a call is kept.</summary>
    public static readonly TimeSpan CallDays = TimeSpan.FromDays(90);

    private const string _columns =
        "id, at, key_id, key_name, tool, arguments::text, outcome, status, rows, bytes, masked, truncated, duration_ms";

    /// <summary>Stores a call.</summary>
    /// <param name="call">The call.</param>
    /// <param name="cancellationToken">Stops the write.</param>
    /// <returns>A task that ends once it is stored.</returns>
    public async Task InsertAsync(AgentCall call, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(call);

        await using var command = dataSource.CreateCommand(
            """
            INSERT INTO mcp.agent_call
                (id, at, key_id, key_name, tool, arguments, outcome, status, rows, bytes, masked, truncated, duration_ms,
                 answer)
            VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10, $11, $12, $13, $14)
            """);

        command.Parameters.AddWithValue(call.Id);
        command.Parameters.AddWithValue(call.At);
        command.Parameters.AddWithValue(call.KeyId);
        command.Parameters.AddWithValue(call.KeyName);
        command.Parameters.AddWithValue(call.Tool);
        command.Parameters.AddWithValue(call.Arguments);
        command.Parameters.AddWithValue(call.Outcome);
        command.Parameters.AddWithValue(call.Status);
        command.Parameters.AddWithValue(call.Rows);
        command.Parameters.AddWithValue(call.Bytes);
        command.Parameters.AddWithValue(call.Masked);
        command.Parameters.AddWithValue(call.Truncated);
        command.Parameters.AddWithValue(call.DurationMs);
        command.Parameters.AddWithValue((object?)call.Answer ?? DBNull.Value);

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    /// <summary>The calls of a window, newest first, a page at a time, without their answers.</summary>
    /// <param name="filter">The window and what to keep.</param>
    /// <param name="cancellationToken">Stops the read.</param>
    /// <returns>The calls.</returns>
    public async Task<IReadOnlyList<AgentCall>> ListAsync(AgentCallFilter filter, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(filter);

        await using var command = dataSource.CreateCommand(
            $"""
            SELECT {_columns}, NULL::text FROM mcp.agent_call
            WHERE at >= $1 AND at < $2
              AND ($3::uuid IS NULL OR key_id = $3)
              AND ($4::text IS NULL OR tool = $4)
              AND ($5::text IS NULL OR outcome = $5)
              AND ($6::timestamptz IS NULL OR (at, id) < ($6, $7))
            ORDER BY at DESC, id DESC
            LIMIT $8
            """);

        command.Parameters.AddWithValue(filter.From);
        command.Parameters.AddWithValue(filter.To);
        command.Parameters.AddWithValue(NpgsqlTypes.NpgsqlDbType.Uuid, (object?)filter.KeyId ?? DBNull.Value);
        command.Parameters.AddWithValue(NpgsqlTypes.NpgsqlDbType.Text, (object?)filter.Tool ?? DBNull.Value);
        command.Parameters.AddWithValue(NpgsqlTypes.NpgsqlDbType.Text, (object?)filter.Outcome ?? DBNull.Value);
        command.Parameters.AddWithValue(
            NpgsqlTypes.NpgsqlDbType.TimestampTz,
            (object?)filter.Before?.At ?? DBNull.Value);
        command.Parameters.AddWithValue(NpgsqlTypes.NpgsqlDbType.Uuid, (object?)filter.Before?.Id ?? DBNull.Value);
        command.Parameters.AddWithValue(filter.Limit);

        return await ReadAsync(command, cancellationToken);
    }

    /// <summary>One call with exactly what the agent got, while it is kept.</summary>
    /// <param name="id">The call.</param>
    /// <param name="cancellationToken">Stops the read.</param>
    /// <returns>The call, or null.</returns>
    public async Task<AgentCall?> FindAsync(Guid id, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            $"SELECT {_columns}, answer FROM mcp.agent_call WHERE id = $1");
        command.Parameters.AddWithValue(id);

        return (await ReadAsync(command, cancellationToken)).SingleOrDefault();
    }

    /// <summary>What agents did over a window, added up.</summary>
    /// <param name="from">The window's start.</param>
    /// <param name="to">The window's end.</param>
    /// <param name="keyId">Only this key's calls; null for all.</param>
    /// <param name="cancellationToken">Stops the read.</param>
    /// <returns>The totals.</returns>
    public async Task<AgentCallTotals> TotalsAsync(
        DateTimeOffset from,
        DateTimeOffset to,
        Guid? keyId,
        CancellationToken cancellationToken)
    {
        const string window = "at >= $1 AND at < $2 AND ($3::uuid IS NULL OR key_id = $3)";

        await using var batch = dataSource.CreateBatch();
        batch.BatchCommands.Add(Command(
            $"""
            SELECT count(*), count(*) FILTER (WHERE outcome = 'refused'), count(*) FILTER (WHERE outcome = 'failed'),
                   coalesce(sum(rows), 0), coalesce(sum(bytes), 0), coalesce(sum(masked), 0)
            FROM mcp.agent_call WHERE {window}
            """));
        batch.BatchCommands.Add(Command(
            $"""
            SELECT key_id::text, (array_agg(key_name ORDER BY at DESC))[1], count(*),
                   count(*) FILTER (WHERE outcome <> 'answered'), sum(bytes), sum(masked), max(at)
            FROM mcp.agent_call WHERE {window}
            GROUP BY key_id ORDER BY count(*) DESC LIMIT 50
            """));
        batch.BatchCommands.Add(Command(
            $"""
            SELECT tool, tool, count(*), count(*) FILTER (WHERE outcome <> 'answered'), sum(bytes), sum(masked), max(at)
            FROM mcp.agent_call WHERE {window}
            GROUP BY tool ORDER BY count(*) DESC
            """));
        batch.BatchCommands.Add(Command(
            $"""
            SELECT date_trunc('hour', at), count(*), count(*) FILTER (WHERE outcome <> 'answered')
            FROM mcp.agent_call WHERE {window}
            GROUP BY 1 ORDER BY 1
            """));

        await using var reader = await batch.ExecuteReaderAsync(cancellationToken);
        await reader.ReadAsync(cancellationToken);
        var (calls, refused, failed, rows, bytes, masked) = (
            reader.GetInt64(0),
            reader.GetInt64(1),
            reader.GetInt64(2),
            reader.GetInt64(3),
            reader.GetInt64(4),
            reader.GetInt64(5));

        await reader.NextResultAsync(cancellationToken);
        var agents = await GroupsAsync(reader, cancellationToken);
        await reader.NextResultAsync(cancellationToken);
        var tools = await GroupsAsync(reader, cancellationToken);
        await reader.NextResultAsync(cancellationToken);
        var hours = new List<AgentCallHour>();

        while (await reader.ReadAsync(cancellationToken))
        {
            hours.Add(new AgentCallHour(reader.GetFieldValue<DateTimeOffset>(0), reader.GetInt64(1), reader.GetInt64(2)));
        }

        return new AgentCallTotals(calls, refused, failed, rows, bytes, masked, agents, tools, hours);

        NpgsqlBatchCommand Command(string sql)
        {
            var command = new NpgsqlBatchCommand(sql);
            command.Parameters.AddWithValue(from);
            command.Parameters.AddWithValue(to);
            command.Parameters.AddWithValue(NpgsqlTypes.NpgsqlDbType.Uuid, (object?)keyId ?? DBNull.Value);

            return command;
        }
    }

    /// <summary>Forgets answers past 7 days and calls past 90.</summary>
    /// <param name="now">The time.</param>
    /// <param name="cancellationToken">Stops the work.</param>
    /// <returns>A task that ends once done.</returns>
    public async Task CleanAsync(DateTimeOffset now, CancellationToken cancellationToken)
    {
        // Two statements with positional parameters must be two commands of a batch: PostgreSQL refuses them as one.
        await using var batch = dataSource.CreateBatch();

        var forget = new NpgsqlBatchCommand(
            "UPDATE mcp.agent_call SET answer = NULL WHERE answer IS NOT NULL AND at < $1");
        forget.Parameters.AddWithValue(now - AnswerDays);
        batch.BatchCommands.Add(forget);

        var delete = new NpgsqlBatchCommand("DELETE FROM mcp.agent_call WHERE at < $1");
        delete.Parameters.AddWithValue(now - CallDays);
        batch.BatchCommands.Add(delete);

        await batch.ExecuteNonQueryAsync(cancellationToken);
    }

    private static async Task<IReadOnlyList<AgentCallGroup>> GroupsAsync(
        NpgsqlDataReader reader,
        CancellationToken cancellationToken)
    {
        var groups = new List<AgentCallGroup>();

        while (await reader.ReadAsync(cancellationToken))
        {
            groups.Add(new AgentCallGroup(
                reader.GetString(0),
                reader.GetString(1),
                reader.GetInt64(2),
                reader.GetInt64(3),
                reader.GetInt64(4),
                reader.GetInt64(5),
                reader.GetFieldValue<DateTimeOffset>(6)));
        }

        return groups;
    }

    private static async Task<IReadOnlyList<AgentCall>> ReadAsync(
        NpgsqlCommand command,
        CancellationToken cancellationToken)
    {
        var calls = new List<AgentCall>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        while (await reader.ReadAsync(cancellationToken))
        {
            calls.Add(new AgentCall(
                reader.GetGuid(0),
                reader.GetFieldValue<DateTimeOffset>(1),
                reader.GetGuid(2),
                reader.GetString(3),
                reader.GetString(4),
                reader.GetString(5),
                reader.GetString(6),
                reader.GetInt32(7),
                reader.GetInt32(8),
                reader.GetInt32(9),
                reader.GetInt32(10),
                reader.GetBoolean(11),
                reader.GetInt32(12),
                reader.IsDBNull(13) ? null : reader.GetString(13)));
        }

        return calls;
    }
}
