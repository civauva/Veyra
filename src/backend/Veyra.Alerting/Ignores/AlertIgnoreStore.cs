using Npgsql;
using NpgsqlTypes;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Ignores;

/// <summary>Reads and writes the ignores in <c>alerting.alert_ignore</c> (ADR 0031).</summary>
/// <param name="dataSource">The PostgreSQL data source.</param>
internal sealed class AlertIgnoreStore(NpgsqlDataSource dataSource)
{
    private const string _columns =
        "id, rule, block_kind, block_name, part, until, created_at, created_by_id, created_by_name";

    /// <summary>
    /// Stores an ignore. One that covers the same line already is kept, with the new end and author.
    /// </summary>
    /// <param name="ignore">The ignore.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>The ignore as stored, with the ID of the one it replaced.</returns>
    public async Task<AlertIgnore> SaveAsync(AlertIgnore ignore, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(ignore);

        await using var command = dataSource.CreateCommand(
            $"""
            INSERT INTO alerting.alert_ignore ({_columns})
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            ON CONFLICT (rule, block_kind, block_name, (coalesce(part, '')))
            DO UPDATE SET
                until = excluded.until,
                created_at = excluded.created_at,
                created_by_id = excluded.created_by_id,
                created_by_name = excluded.created_by_name
            RETURNING {_columns}
            """);
        command.Parameters.AddWithValue(ignore.Id);
        command.Parameters.AddWithValue(ignore.Rule);
        command.Parameters.AddWithValue(AlertSubject.KindNameOf(ignore.Kind));
        command.Parameters.AddWithValue(ignore.Name);
        command.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)ignore.Part ?? DBNull.Value);
        command.Parameters.AddWithValue(NpgsqlDbType.TimestampTz, (object?)ignore.Until ?? DBNull.Value);
        command.Parameters.AddWithValue(ignore.CreatedAt);
        command.Parameters.AddWithValue(NpgsqlDbType.Uuid, (object?)ignore.CreatedById ?? DBNull.Value);
        command.Parameters.AddWithValue(ignore.CreatedByName);

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        await reader.ReadAsync(cancellationToken);

        return Read(reader);
    }

    /// <summary>Lists the ignores that hold at a time, the newest first.</summary>
    /// <param name="now">The time.</param>
    /// <param name="rule">Only the ignores of this rule.</param>
    /// <param name="kind">Only the ignores of this kind of block; goes with <paramref name="name"/>.</param>
    /// <param name="name">Only the ignores of this block.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The ignores.</returns>
    public async Task<IReadOnlyList<AlertIgnore>> ListAsync(
        DateTimeOffset now,
        string? rule,
        AlertBlockKind? kind,
        string? name,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            $"""
            SELECT {_columns}
            FROM alerting.alert_ignore
            WHERE (until IS NULL OR until > $1)
              AND ($2::text IS NULL OR rule = $2)
              AND ($3::text IS NULL OR block_kind = $3)
              AND ($4::text IS NULL OR block_name = $4)
            ORDER BY created_at DESC, id DESC
            """);
        command.Parameters.AddWithValue(now);
        command.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)rule ?? DBNull.Value);
        command.Parameters.AddWithValue(
            NpgsqlDbType.Text,
            kind is { } some ? AlertSubject.KindNameOf(some) : DBNull.Value);
        command.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)name ?? DBNull.Value);

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        var ignores = new List<AlertIgnore>();

        while (await reader.ReadAsync(cancellationToken))
        {
            ignores.Add(Read(reader));
        }

        return ignores;
    }

    /// <summary>Removes an ignore, so its rule judges the line again.</summary>
    /// <param name="id">The ignore's ID.</param>
    /// <param name="cancellationToken">Cancels the delete.</param>
    /// <returns><see langword="false"/> when no ignore has this ID.</returns>
    public async Task<bool> DeleteAsync(Guid id, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand("DELETE FROM alerting.alert_ignore WHERE id = $1");
        command.Parameters.AddWithValue(id);

        return await command.ExecuteNonQueryAsync(cancellationToken) > 0;
    }

    /// <summary>Removes the ignores that ended by a time.</summary>
    /// <param name="now">The time.</param>
    /// <param name="cancellationToken">Cancels the delete.</param>
    /// <returns>How many were removed.</returns>
    public async Task<int> DeleteEndedAsync(DateTimeOffset now, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand("DELETE FROM alerting.alert_ignore WHERE until <= $1");
        command.Parameters.AddWithValue(now);

        return await command.ExecuteNonQueryAsync(cancellationToken);
    }

    private static AlertIgnore Read(NpgsqlDataReader reader) => new(
        reader.GetGuid(0),
        reader.GetString(1),
        AlertSubject.TryParseKind(reader.GetString(2), out var kind) ? kind : AlertBlockKind.Service,
        reader.GetString(3),
        reader.IsDBNull(4) ? null : reader.GetString(4),
        reader.IsDBNull(5) ? null : reader.GetFieldValue<DateTimeOffset>(5),
        reader.GetFieldValue<DateTimeOffset>(6),
        reader.IsDBNull(7) ? null : reader.GetGuid(7),
        reader.GetString(8));
}
