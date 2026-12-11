using System.Text.Json;
using Npgsql;
using NpgsqlTypes;
using Veyra.Query.Topology.Catalog;

namespace Veyra.Query.Topology.Maps;

/// <summary>
/// Keeps the topology maps (ADR 0078), each as one document with a version. The first read makes the catalog kept on
/// the dependency map into the first map, once.
/// </summary>
internal sealed class TopologyMapStore(NpgsqlDataSource dataSource, TopologyCatalogStore catalog, TimeProvider clock)
{
    private static readonly JsonSerializerOptions _json = new(JsonSerializerDefaults.Web);

    /// <summary>The maps, by name, after making the first one from the catalog when that was never done.</summary>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The maps.</returns>
    public async Task<IReadOnlyList<TopologyMapSummary>> ListAsync(CancellationToken cancellationToken)
    {
        await SeedAsync(cancellationToken);
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var command = new NpgsqlCommand(
            """
            SELECT id, name, document, version, saved_by, saved_at
            FROM query.topology_map ORDER BY lower(name), id
            """,
            connection);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var maps = new List<TopologyMapSummary>();

        while (await reader.ReadAsync(cancellationToken))
        {
            var map = Read(reader);
            maps.Add(new TopologyMapSummary(
                map.Id,
                map.Name,
                map.Zones.Count,
                map.Blocks.Count,
                map.Blocks.Count(block => block.Link is not null),
                map.Version,
                map.SavedBy!,
                map.SavedAt!.Value));
        }

        return maps;
    }

    /// <summary>One map, or null when there is none with the ID.</summary>
    /// <param name="id">The map's ID.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The map, or null.</returns>
    public async Task<TopologyMapDocument?> GetAsync(string id, CancellationToken cancellationToken)
    {
        await SeedAsync(cancellationToken);
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);

        return await GetAsync(connection, null, id, false, cancellationToken);
    }

    /// <summary>Makes an empty map.</summary>
    /// <param name="name">Its name.</param>
    /// <param name="by">Who made it.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>The map, or null when another map has the name.</returns>
    public async Task<TopologyMapDocument?> CreateAsync(string name, string by, CancellationToken cancellationToken)
    {
        // The catalog becomes the first map before any other is made, so a new map cannot take its name first.
        await SeedAsync(cancellationToken);

        var map = new TopologyMapDocument(Guid.NewGuid().ToString("n")[..12], name.Trim(), [], [], []);
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);

        return await InsertAsync(connection, null, map, by, cancellationToken) ? await GetAsync(connection, null, map.Id, false, cancellationToken) : null;
    }

    /// <summary>
    /// Saves a map whole, from the version it was read at: a save from an older version is refused, so nobody
    /// overwrites a change they did not see.
    /// </summary>
    /// <param name="map">The map, with the version it was read at.</param>
    /// <param name="by">Who saves it.</param>
    /// <param name="sees">
    /// Whether the saver may see a dependency map block: what they could not see is kept as it was (ADR 0047).
    /// </param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>What the save came to.</returns>
    public async Task<TopologyMapSave> SaveAsync(
        TopologyMapDocument map,
        string by,
        Func<string, bool> sees,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(map);
        ArgumentNullException.ThrowIfNull(sees);
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);
        var current = await GetAsync(connection, transaction, map.Id, true, cancellationToken);

        if (current is null)
        {
            return new TopologyMapSave(null, Missing: true);
        }

        if (current.Version != map.Version)
        {
            return new TopologyMapSave(null, current);
        }

        if (await NameTakenAsync(connection, transaction, map.Name.Trim(), map.Id, cancellationToken))
        {
            return new TopologyMapSave(null, NameTaken: true);
        }

        map = TopologyMapHidden.Keep(map, current, sees);

        await using (var command = new NpgsqlCommand(
            """
            UPDATE query.topology_map
            SET name = @name, document = @document, version = version + 1, saved_at = @at, saved_by = @by
            WHERE id = @id
            """,
            connection,
            transaction))
        {
            command.Parameters.AddWithValue("id", map.Id);
            command.Parameters.AddWithValue("name", map.Name.Trim());
            command.Parameters.Add(new NpgsqlParameter("document", NpgsqlDbType.Jsonb) { Value = Document(map) });
            command.Parameters.AddWithValue("at", clock.GetUtcNow());
            command.Parameters.AddWithValue("by", by);

            try
            {
                await command.ExecuteNonQueryAsync(cancellationToken);
            }
            catch (PostgresException exception) when (exception.SqlState == PostgresErrorCodes.UniqueViolation)
            {
                // Another map took the name in the meantime.
                return new TopologyMapSave(null, NameTaken: true);
            }
        }

        var saved = await GetAsync(connection, transaction, map.Id, false, cancellationToken);
        await transaction.CommitAsync(cancellationToken);

        return new TopologyMapSave(saved);
    }

    /// <summary>Deletes a map.</summary>
    /// <param name="id">Its ID.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>The map as it was, or null when there was none.</returns>
    public async Task<TopologyMapDocument?> DeleteAsync(string id, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var command = new NpgsqlCommand(
            "DELETE FROM query.topology_map WHERE id = @id RETURNING id, name, document, version, saved_by, saved_at",
            connection);
        command.Parameters.AddWithValue("id", id);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        return await reader.ReadAsync(cancellationToken) ? Read(reader) : null;
    }

    /// <summary>When each of some dependency map blocks was last seen, for the ones the map remembers.</summary>
    /// <param name="links">The blocks' IDs.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>When each was last seen, by ID.</returns>
    public async Task<IReadOnlyDictionary<string, DateTimeOffset>> LastSeenAsync(
        IReadOnlyCollection<string> links,
        CancellationToken cancellationToken)
    {
        var seen = new Dictionary<string, DateTimeOffset>(StringComparer.Ordinal);

        if (links.Count == 0)
        {
            return seen;
        }

        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var command = new NpgsqlCommand(
            "SELECT node_id, seen_at FROM query.topology_seen WHERE node_id = ANY(@ids)",
            connection);
        command.Parameters.AddWithValue("ids", links.ToArray());
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        while (await reader.ReadAsync(cancellationToken))
        {
            seen[reader.GetString(0)] = reader.GetFieldValue<DateTimeOffset>(1);
        }

        return seen;
    }

    // Makes the catalog into the first map, once: the seeded row is taken in the same transaction as the map is
    // written, so two first reads at once make one map.
    private async Task SeedAsync(CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);

        await using (var check = new NpgsqlCommand("SELECT 1 FROM query.topology_map_seeded", connection))
        {
            if (await check.ExecuteScalarAsync(cancellationToken) is not null)
            {
                return;
            }
        }

        var saved = await catalog.GetAsync(cancellationToken);
        var names = new Dictionary<string, string>(StringComparer.Ordinal);

        await using (var command = new NpgsqlCommand("SELECT node_id, name FROM query.topology_seen", connection))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                names[reader.GetString(0)] = reader.GetString(1);
            }
        }

        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        await using (var take = new NpgsqlCommand(
            "INSERT INTO query.topology_map_seeded (id, seeded_at) VALUES (1, @at) ON CONFLICT DO NOTHING",
            connection,
            transaction))
        {
            take.Parameters.AddWithValue("at", clock.GetUtcNow());

            if (await take.ExecuteNonQueryAsync(cancellationToken) == 0)
            {
                return;
            }
        }

        if (TopologyMapSeed.From(saved, Guid.NewGuid().ToString("n")[..12], names) is { } first)
        {
            // Within the rules, so the map can be saved again; under another name if one has it.
            var whole = TopologyMapSeed.Within(first);

            if (!await InsertAsync(connection, transaction, whole, saved.SavedBy ?? "Veyra", cancellationToken))
            {
                await InsertAsync(
                    connection,
                    transaction,
                    whole with { Name = $"{whole.Name} (from the dependency map)" },
                    saved.SavedBy ?? "Veyra",
                    cancellationToken);
            }
        }

        await transaction.CommitAsync(cancellationToken);
    }

    private async Task<bool> InsertAsync(
        NpgsqlConnection connection,
        NpgsqlTransaction? transaction,
        TopologyMapDocument map,
        string by,
        CancellationToken cancellationToken)
    {
        await using var command = new NpgsqlCommand(
            """
            INSERT INTO query.topology_map (id, name, document, version, saved_at, saved_by)
            VALUES (@id, @name, @document, 1, @at, @by)
            ON CONFLICT DO NOTHING
            """,
            connection,
            transaction);
        command.Parameters.AddWithValue("id", map.Id);
        command.Parameters.AddWithValue("name", map.Name);
        command.Parameters.Add(new NpgsqlParameter("document", NpgsqlDbType.Jsonb) { Value = Document(map) });
        command.Parameters.AddWithValue("at", clock.GetUtcNow());
        command.Parameters.AddWithValue("by", by);

        return await command.ExecuteNonQueryAsync(cancellationToken) == 1;
    }

    private static async Task<bool> NameTakenAsync(
        NpgsqlConnection connection,
        NpgsqlTransaction transaction,
        string name,
        string id,
        CancellationToken cancellationToken)
    {
        await using var command = new NpgsqlCommand(
            "SELECT 1 FROM query.topology_map WHERE lower(name) = lower(@name) AND id <> @id",
            connection,
            transaction);
        command.Parameters.AddWithValue("name", name);
        command.Parameters.AddWithValue("id", id);

        return await command.ExecuteScalarAsync(cancellationToken) is not null;
    }

    private static async Task<TopologyMapDocument?> GetAsync(
        NpgsqlConnection connection,
        NpgsqlTransaction? transaction,
        string id,
        bool locked,
        CancellationToken cancellationToken)
    {
        await using var command = new NpgsqlCommand(
            "SELECT id, name, document, version, saved_by, saved_at FROM query.topology_map WHERE id = @id"
                + (locked ? " FOR UPDATE" : string.Empty),
            connection,
            transaction);
        command.Parameters.AddWithValue("id", id);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        return await reader.ReadAsync(cancellationToken) ? Read(reader) : null;
    }

    // The document holds what people edit; the ID, name, version, and who saved it are columns of their own.
    private static string Document(TopologyMapDocument map) =>
        JsonSerializer.Serialize(new Stored(map.Zones, map.Blocks, map.Lines, map.Dismissed ?? []), _json);

    private static TopologyMapDocument Read(NpgsqlDataReader reader)
    {
        var stored = JsonSerializer.Deserialize<Stored>(reader.GetString(2), _json)
            ?? new Stored([], [], [], []);

        return new TopologyMapDocument(
            reader.GetString(0),
            reader.GetString(1),
            stored.Zones,
            stored.Blocks,
            stored.Lines,
            stored.Dismissed,
            reader.GetInt64(3),
            reader.GetString(4),
            reader.GetFieldValue<DateTimeOffset>(5));
    }

    private sealed record Stored(
        IReadOnlyList<TopologyZone> Zones,
        IReadOnlyList<TopologyMapBlock> Blocks,
        IReadOnlyList<TopologyMapLine> Lines,
        IReadOnlyList<string> Dismissed);
}
