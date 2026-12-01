using Npgsql;
using NpgsqlTypes;

namespace Veyra.Query.City;

/// <summary>
/// The City's lots in <c>query.city_lot</c> (ADR 0052). Each read gives new blocks their lots and keeps the rest, under
/// a transaction-level advisory lock on the grouping and scope, so two reads never give one lot twice. When nothing
/// moved and every block was seen within the hour, it writes nothing, so a city refreshed every few seconds costs one
/// small read.
/// </summary>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
internal sealed class CityLotStore(NpgsqlDataSource dataSource)
{
    /// <summary>How stale a block's last sighting may grow before a read writes it again.</summary>
    public static readonly TimeSpan Refresh = TimeSpan.FromHours(1);

    /// <summary>Gives the blocks a read found their lots, and answers every lot of the city.</summary>
    /// <param name="grouping">The grouping: <c>system</c>, <c>host</c>, or <c>environment</c>.</param>
    /// <param name="scope">The environment the city is of, or empty for every one.</param>
    /// <param name="seen">The blocks the read found, with their districts.</param>
    /// <param name="now">The time of the read.</param>
    /// <param name="pinned">The blocks pinned to their lots in the catalog.</param>
    /// <param name="cancellationToken">Cancels the work.</param>
    /// <returns>Every lot, by district and lot.</returns>
    public async Task<IReadOnlyList<CityLot>> KeepAsync(
        string grouping,
        string scope,
        IReadOnlyList<CityPlacement> seen,
        DateTimeOffset now,
        IReadOnlySet<string> pinned,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(seen);

        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        await using (var command = new NpgsqlCommand(
            "SELECT pg_advisory_xact_lock(hashtext('query.city_lot'), hashtext(@grouping || '/' || @scope))",
            connection,
            transaction))
        {
            command.Parameters.AddWithValue("grouping", grouping);
            command.Parameters.AddWithValue("scope", scope);
            await command.ExecuteNonQueryAsync(cancellationToken);
        }

        var existing = await ReadAsync(connection, transaction, grouping, scope, cancellationToken);
        var after = CityLots.Assign(existing, seen, now, pinned);

        if (Moved(existing, after, now))
        {
            await WriteAsync(connection, transaction, grouping, scope, after, cancellationToken);
        }

        await transaction.CommitAsync(cancellationToken);

        return after;
    }

    // Whether a lot was given, taken, or freed, or a block's last sighting grew older than the refresh.
    private static bool Moved(List<CityLot> before, IReadOnlyList<CityLot> after, DateTimeOffset now)
    {
        if (before.Count != after.Count)
        {
            return true;
        }

        var was = before.ToDictionary(lot => lot.NodeId, StringComparer.Ordinal);

        return after.Any(lot =>
            !was.TryGetValue(lot.NodeId, out var old)
            || old.District != lot.District
            || old.Lot != lot.Lot
            || old.Name != lot.Name
            || old.Kind != lot.Kind
            || old.Pinned != lot.Pinned
            || (lot.SeenAt == now && now - old.SeenAt > Refresh));
    }

    private static async Task<List<CityLot>> ReadAsync(
        NpgsqlConnection connection,
        NpgsqlTransaction transaction,
        string grouping,
        string scope,
        CancellationToken cancellationToken)
    {
        var lots = new List<CityLot>();

        await using var command = new NpgsqlCommand(
            """
            SELECT node_id, district, lot, name, kind, environment, seen_at, pinned
            FROM query.city_lot
            WHERE grouping = @grouping AND scope = @scope
            ORDER BY district, lot
            """,
            connection,
            transaction);
        command.Parameters.AddWithValue("grouping", grouping);
        command.Parameters.AddWithValue("scope", scope);

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        while (await reader.ReadAsync(cancellationToken))
        {
            lots.Add(new CityLot(
                reader.GetString(0),
                reader.GetString(1),
                reader.GetInt32(2),
                reader.GetString(3),
                reader.GetString(4),
                reader.IsDBNull(5) ? null : reader.GetString(5),
                reader.GetFieldValue<DateTimeOffset>(6),
                reader.GetBoolean(7)));
        }

        return lots;
    }

    // The city's lots replaced at once: few rows, one per block, inside the lock.
    private static async Task WriteAsync(
        NpgsqlConnection connection,
        NpgsqlTransaction transaction,
        string grouping,
        string scope,
        IReadOnlyList<CityLot> lots,
        CancellationToken cancellationToken)
    {
        await using (var delete = new NpgsqlCommand(
            "DELETE FROM query.city_lot WHERE grouping = @grouping AND scope = @scope",
            connection,
            transaction))
        {
            delete.Parameters.AddWithValue("grouping", grouping);
            delete.Parameters.AddWithValue("scope", scope);
            await delete.ExecuteNonQueryAsync(cancellationToken);
        }

        if (lots.Count == 0)
        {
            return;
        }

        await using var insert = new NpgsqlCommand(
            """
            INSERT INTO query.city_lot
                (grouping, scope, node_id, district, lot, name, kind, environment, seen_at, pinned)
            SELECT @grouping, @scope, *
            FROM unnest(@ids, @districts, @lots, @names, @kinds, @environments, @seen, @pinned)
            """,
            connection,
            transaction);
        insert.Parameters.AddWithValue("grouping", grouping);
        insert.Parameters.AddWithValue("scope", scope);
        insert.Parameters.AddWithValue("ids", lots.Select(lot => lot.NodeId).ToArray());
        insert.Parameters.AddWithValue("districts", lots.Select(lot => lot.District).ToArray());
        insert.Parameters.AddWithValue("lots", lots.Select(lot => lot.Lot).ToArray());
        insert.Parameters.AddWithValue("names", lots.Select(lot => lot.Name).ToArray());
        insert.Parameters.AddWithValue("kinds", lots.Select(lot => lot.Kind).ToArray());
        insert.Parameters.Add(new NpgsqlParameter("environments", NpgsqlDbType.Array | NpgsqlDbType.Text)
        {
            Value = lots.Select(lot => (object?)lot.Environment ?? DBNull.Value).ToArray(),
        });
        insert.Parameters.AddWithValue("seen", lots.Select(lot => lot.SeenAt.ToUniversalTime()).ToArray());
        insert.Parameters.AddWithValue("pinned", lots.Select(lot => lot.Pinned).ToArray());
        await insert.ExecuteNonQueryAsync(cancellationToken);
    }
}
