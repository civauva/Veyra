using Npgsql;
using Veyra.Core.Alerts;

namespace Veyra.Query.Things;

/// <summary>Reads and writes display names in <c>query.display_name</c>, one row a thing (ADR 0072).</summary>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
internal sealed class DisplayNameStore(NpgsqlDataSource dataSource)
{
    /// <summary>Lists every display name.</summary>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The names, by kind and name.</returns>
    public async Task<IReadOnlyList<ThingDisplayName>> ListAsync(CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            "SELECT kind, name, display_name, changed_by, changed_at FROM query.display_name ORDER BY kind, name");
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        var names = new List<ThingDisplayName>();

        while (await reader.ReadAsync(cancellationToken))
        {
            if (DisplayNameKinds.TryParse(reader.GetString(0), out var kind))
            {
                names.Add(new ThingDisplayName(
                    kind,
                    reader.GetString(1),
                    reader.GetString(2),
                    reader.GetString(3),
                    reader.GetFieldValue<DateTimeOffset>(4)));
            }
        }

        return names;
    }

    /// <summary>Sets a thing's display name, or clears it, and says what it was.</summary>
    /// <param name="kind">The kind of thing.</param>
    /// <param name="name">Its name.</param>
    /// <param name="displayName">The new display name, or <see langword="null"/> to clear it.</param>
    /// <param name="changedBy">Who changed it.</param>
    /// <param name="changedAt">When.</param>
    /// <param name="cancellationToken">Cancels the change.</param>
    /// <returns>The name before, or <see langword="null"/> when it had none.</returns>
    public async Task<string?> SetAsync(
        AlertBlockKind kind,
        string name,
        string? displayName,
        string changedBy,
        DateTimeOffset changedAt,
        CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        string? before;

        await using (var read = new NpgsqlCommand(
            "SELECT display_name FROM query.display_name WHERE kind = $1 AND name = $2 FOR UPDATE",
            connection,
            transaction))
        {
            read.Parameters.AddWithValue(DisplayNameKinds.Text(kind));
            read.Parameters.AddWithValue(name);
            before = await read.ExecuteScalarAsync(cancellationToken) as string;
        }

        await using (var write = new NpgsqlCommand(
            displayName is null
                ? "DELETE FROM query.display_name WHERE kind = $1 AND name = $2"
                : """
                  INSERT INTO query.display_name (kind, name, display_name, changed_by, changed_at)
                  VALUES ($1, $2, $3, $4, $5)
                  ON CONFLICT (kind, name) DO UPDATE
                  SET display_name = EXCLUDED.display_name, changed_by = EXCLUDED.changed_by,
                      changed_at = EXCLUDED.changed_at
                  """,
            connection,
            transaction))
        {
            write.Parameters.AddWithValue(DisplayNameKinds.Text(kind));
            write.Parameters.AddWithValue(name);

            if (displayName is not null)
            {
                write.Parameters.AddWithValue(displayName);
                write.Parameters.AddWithValue(changedBy);
                write.Parameters.AddWithValue(changedAt);
            }

            await write.ExecuteNonQueryAsync(cancellationToken);
        }

        await transaction.CommitAsync(cancellationToken);

        return before;
    }
}
