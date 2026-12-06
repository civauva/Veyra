using Npgsql;

namespace Veyra.Access.Pins;

/// <summary>
/// Reads and writes the things people pinned to the menu, in <c>access.pin</c> (ADR 0058): at most
/// <see cref="MaxPins"/> per person, in the order pinned.
/// </summary>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
/// <param name="clock">Stamps each pin.</param>
internal sealed class PinStore(NpgsqlDataSource dataSource, TimeProvider clock)
{
    /// <summary>The most things one person may pin; the menu shows them all.</summary>
    public const int MaxPins = 10;

    /// <summary>Lists a person's pins.</summary>
    /// <param name="ownerId">The person.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The things' IDs, in the order pinned; empty when none.</returns>
    public async Task<IReadOnlyList<string>> ListAsync(Guid ownerId, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            "SELECT thing FROM access.pin WHERE owner_id = $1 ORDER BY position, pinned_at");
        command.Parameters.AddWithValue(ownerId);

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        var things = new List<string>();

        while (await reader.ReadAsync(cancellationToken))
        {
            things.Add(reader.GetString(0));
        }

        return things;
    }

    /// <summary>
    /// Pins a thing after the person's other pins, unless it is pinned already, which keeps its place.
    /// </summary>
    /// <param name="ownerId">The person.</param>
    /// <param name="thing">The thing's ID, already checked.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>Whether it is pinned now, and why not.</returns>
    public async Task<PinChange> PinAsync(Guid ownerId, string thing, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(thing);

        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        // Locking the person's row serialises their pins, so two pins at once cannot pass the limit together.
        await using (var lockCommand = new NpgsqlCommand(
            "SELECT 1 FROM access.user_account WHERE id = $1 FOR UPDATE",
            connection,
            transaction))
        {
            lockCommand.Parameters.AddWithValue(ownerId);

            if (await lockCommand.ExecuteScalarAsync(cancellationToken) is null)
            {
                return PinChange.NoPerson;
            }
        }

        var (pinned, count, last) = await ReadAsync(connection, transaction, ownerId, thing, cancellationToken);

        if (pinned)
        {
            return PinChange.Pinned;
        }

        if (count >= MaxPins)
        {
            return PinChange.Full;
        }

        await using (var insert = new NpgsqlCommand(
            "INSERT INTO access.pin (owner_id, thing, position, pinned_at) VALUES ($1, $2, $3, $4)",
            connection,
            transaction))
        {
            insert.Parameters.AddWithValue(ownerId);
            insert.Parameters.AddWithValue(thing);
            insert.Parameters.AddWithValue(last + 1);
            insert.Parameters.AddWithValue(clock.GetUtcNow());

            await insert.ExecuteNonQueryAsync(cancellationToken);
        }

        await transaction.CommitAsync(cancellationToken);

        return PinChange.Pinned;
    }

    /// <summary>Unpins a thing; nothing happens when it was not pinned.</summary>
    /// <param name="ownerId">The person.</param>
    /// <param name="thing">The thing's ID.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>A task that completes once the pin is gone.</returns>
    public async Task UnpinAsync(Guid ownerId, string thing, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(thing);

        await using var command = dataSource.CreateCommand("DELETE FROM access.pin WHERE owner_id = $1 AND thing = $2");
        command.Parameters.AddWithValue(ownerId);
        command.Parameters.AddWithValue(thing);

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    // Whether the thing is pinned, how many pins the person has, and the last one's position, in one read.
    private static async Task<(bool Pinned, int Count, int Last)> ReadAsync(
        NpgsqlConnection connection,
        NpgsqlTransaction transaction,
        Guid ownerId,
        string thing,
        CancellationToken cancellationToken)
    {
        await using var command = new NpgsqlCommand(
            """
            SELECT coalesce(bool_or(thing = $2), false), count(*)::int, coalesce(max(position), 0)
            FROM access.pin
            WHERE owner_id = $1
            """,
            connection,
            transaction);
        command.Parameters.AddWithValue(ownerId);
        command.Parameters.AddWithValue(thing);

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        await reader.ReadAsync(cancellationToken);

        return (reader.GetBoolean(0), reader.GetInt32(1), reader.GetInt32(2));
    }
}
