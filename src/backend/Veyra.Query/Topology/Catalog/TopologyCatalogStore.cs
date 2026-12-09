using Npgsql;

namespace Veyra.Query.Topology.Catalog;

/// <summary>
/// The hand-made part of the topology in the query schema (VEY-125, ADR 0043): read whole, and replaced whole in one
/// transaction, so a Save never leaves half a map and every reader sees the same one. Each save names the version it
/// was made from and moves it on, and every system ID ever saved is kept, so none is given to another system
/// (ADR 0046).
/// </summary>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
/// <param name="clock">The time of a save.</param>
internal sealed class TopologyCatalogStore(NpgsqlDataSource dataSource, TimeProvider clock)
{
    /// <summary>Reads the catalog as saved.</summary>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The catalog; empty before anyone saved one.</returns>
    public async Task<TopologyCatalog> GetAsync(CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);

        return await ReadAsync(connection, null, cancellationToken);
    }

    private static async Task<TopologyCatalog> ReadAsync(
        NpgsqlConnection connection,
        NpgsqlTransaction? transaction,
        CancellationToken cancellationToken)
    {
        long version = 0;
        string? savedBy = null;
        DateTimeOffset? savedAt = null;
        var layout = TopologyLayouts.Open;

        await using (var command = new NpgsqlCommand(
            "SELECT version, saved_by, saved_at, layout FROM query.topology_saved WHERE id = 1",
            connection,
            transaction))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            if (await reader.ReadAsync(cancellationToken))
            {
                version = reader.GetInt64(0);
                savedBy = reader.GetString(1);
                savedAt = reader.GetFieldValue<DateTimeOffset>(2);
                layout = reader.GetString(3);
            }
        }

        var systems = new List<TopologySystem>();
        var nodes = new List<TopologyNodeSetting>();
        var edges = new List<TopologyDeclaredEdge>();

        await using (var command = new NpgsqlCommand(
            "SELECT id, name, criticality FROM query.topology_system ORDER BY name",
            connection,
            transaction))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                systems.Add(new TopologySystem(reader.GetString(0), reader.GetString(1), Optional(reader, 2)));
            }
        }

        await using (var command = new NpgsqlCommand(
            """
            SELECT node_id, system_id, criticality, pinned_x, pinned_y, hidden, city_pinned, same_as, size_width,
                size_height
            FROM query.topology_node ORDER BY node_id
            """,
            connection,
            transaction))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                nodes.Add(new TopologyNodeSetting(
                    reader.GetString(0),
                    Optional(reader, 1),
                    Optional(reader, 2),
                    reader.IsDBNull(3) || reader.IsDBNull(4)
                        ? null
                        : new TopologyPoint(reader.GetDouble(3), reader.GetDouble(4)),
                    reader.GetBoolean(5),
                    reader.GetBoolean(6),
                    Optional(reader, 7),
                    reader.IsDBNull(8) || reader.IsDBNull(9)
                        ? null
                        : new TopologySize(reader.GetDouble(8), reader.GetDouble(9))));
            }
        }

        await using (var command = new NpgsqlCommand(
            """
            SELECT from_node, to_node, kind, criticality, note
            FROM query.topology_edge ORDER BY from_node, to_node, kind
            """,
            connection,
            transaction))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                edges.Add(new TopologyDeclaredEdge(
                    reader.GetString(0),
                    reader.GetString(1),
                    reader.GetString(2),
                    Optional(reader, 3),
                    Optional(reader, 4)));
            }
        }

        var groupPlaces = new List<TopologyGroupPlace>();
        var blockPlaces = new List<TopologyBlockPlace>();

        await using (var command = new NpgsqlCommand(
            """
            SELECT grouping, group_id, x, y, width, height, label
            FROM query.topology_group_place ORDER BY grouping, group_id
            """,
            connection,
            transaction))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                groupPlaces.Add(new TopologyGroupPlace(
                    reader.GetString(0),
                    reader.GetString(1),
                    reader.GetDouble(2),
                    reader.GetDouble(3),
                    reader.GetDouble(4),
                    reader.GetDouble(5),
                    Optional(reader, 6)));
            }
        }

        await using (var command = new NpgsqlCommand(
            "SELECT grouping, node_id, group_id, x, y FROM query.topology_block_place ORDER BY grouping, node_id",
            connection,
            transaction))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                blockPlaces.Add(new TopologyBlockPlace(
                    reader.GetString(0),
                    reader.GetString(1),
                    reader.GetString(2),
                    reader.GetDouble(3),
                    reader.GetDouble(4)));
            }
        }

        return new TopologyCatalog(
            systems,
            nodes,
            edges,
            version,
            savedBy,
            savedAt,
            groupPlaces,
            blockPlaces,
            layout);
    }

    /// <summary>
    /// Replaces the catalog with a new one, which <see cref="TopologyCatalogRules"/> accepted, when it was made from the
    /// version saved now and gives no new system the ID of one removed before. Saves run one at a time.
    /// </summary>
    /// <param name="catalog">The new catalog, with the version it was made from.</param>
    /// <param name="savedBy">Who saved it.</param>
    /// <param name="cancellationToken">Cancels the save.</param>
    /// <returns>The catalog as it was when saved, or why it was refused.</returns>
    public async Task<TopologyCatalogSave> ReplaceAsync(
        TopologyCatalog catalog,
        string savedBy,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(catalog);

        var now = clock.GetUtcNow();
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        // One save at a time, so two saves made from the same version cannot both pass.
        await using (var locking = new NpgsqlCommand(
            "SELECT pg_advisory_xact_lock(hashtext('query.topology_catalog'))",
            connection,
            transaction))
        {
            await locking.ExecuteNonQueryAsync(cancellationToken);
        }

        var before = await ReadAsync(connection, transaction, cancellationToken);

        if (before.Version != catalog.Version)
        {
            return new TopologyCatalogSave(null, before, null);
        }

        var present = before.Systems.Select(system => system.Id).ToHashSet(StringComparer.Ordinal);
        var added = catalog.Systems.Select(system => system.Id).Where(id => !present.Contains(id)).ToArray();

        if (added.Length > 0)
        {
            await using var used = new NpgsqlCommand(
                "SELECT id FROM query.topology_system_id WHERE id = ANY($1) ORDER BY id LIMIT 1",
                connection,
                transaction);
            used.Parameters.AddWithValue(added);

            if (await used.ExecuteScalarAsync(cancellationToken) is string reused)
            {
                return new TopologyCatalogSave(null, null, reused);
            }
        }

        await using var batch = new NpgsqlBatch(connection, transaction);

        batch.BatchCommands.Add(new NpgsqlBatchCommand("DELETE FROM query.topology_block_place"));
        batch.BatchCommands.Add(new NpgsqlBatchCommand("DELETE FROM query.topology_group_place"));
        batch.BatchCommands.Add(new NpgsqlBatchCommand("DELETE FROM query.topology_edge"));
        batch.BatchCommands.Add(new NpgsqlBatchCommand("DELETE FROM query.topology_node"));
        batch.BatchCommands.Add(new NpgsqlBatchCommand("DELETE FROM query.topology_system"));

        foreach (var system in catalog.Systems)
        {
            batch.BatchCommands.Add(Command(
                "INSERT INTO query.topology_system (id, name, criticality, updated_at) VALUES ($1, $2, $3, $4)",
                system.Id,
                system.Name.Trim(),
                system.Criticality,
                now));
        }

        foreach (var node in catalog.Nodes)
        {
            batch.BatchCommands.Add(Command(
                """
                INSERT INTO query.topology_node
                    (node_id, system_id, criticality, pinned_x, pinned_y, hidden, city_pinned, same_as, size_width,
                     size_height, updated_at)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
                """,
                node.Id,
                node.System,
                node.Criticality,
                node.Pinned?.X,
                node.Pinned?.Y,
                node.Hidden,
                node.CityPinned,
                node.SameAs,
                node.Size?.Width,
                node.Size?.Height,
                now));
        }

        foreach (var edge in catalog.Edges)
        {
            batch.BatchCommands.Add(Command(
                """
                INSERT INTO query.topology_edge (from_node, to_node, kind, criticality, note, updated_at)
                VALUES ($1, $2, $3, $4, $5, $6)
                """,
                edge.From,
                edge.To,
                edge.Kind,
                edge.Criticality,
                string.IsNullOrWhiteSpace(edge.Note) ? null : edge.Note.Trim(),
                now));
        }

        foreach (var group in catalog.GroupPlaces ?? [])
        {
            batch.BatchCommands.Add(Command(
                """
                INSERT INTO query.topology_group_place (grouping, group_id, x, y, width, height, label, updated_at)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                """,
                group.Grouping,
                group.Id,
                group.X,
                group.Y,
                group.Width,
                group.Height,
                string.IsNullOrWhiteSpace(group.Label) ? null : group.Label.Trim(),
                now));
        }

        foreach (var block in catalog.BlockPlaces ?? [])
        {
            batch.BatchCommands.Add(Command(
                """
                INSERT INTO query.topology_block_place (grouping, node_id, group_id, x, y, updated_at)
                VALUES ($1, $2, $3, $4, $5, $6)
                """,
                block.Grouping,
                block.Id,
                block.Group,
                block.X,
                block.Y,
                now));
        }

        foreach (var id in added)
        {
            batch.BatchCommands.Add(Command(
                "INSERT INTO query.topology_system_id (id, first_saved_at) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING",
                id,
                now));
        }

        batch.BatchCommands.Add(Command(
            """
            INSERT INTO query.topology_saved (id, saved_at, saved_by, version, layout) VALUES (1, $1, $2, $3, $4)
            ON CONFLICT (id) DO UPDATE
            SET saved_at = excluded.saved_at, saved_by = excluded.saved_by, version = excluded.version,
                layout = excluded.layout
            """,
            now,
            savedBy,
            before.Version + 1,
            catalog.Layout));

        await batch.ExecuteNonQueryAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);

        return new TopologyCatalogSave(before, null, null);
    }

    private static string? Optional(NpgsqlDataReader reader, int ordinal) =>
        reader.IsDBNull(ordinal) ? null : reader.GetString(ordinal);

    // Each value is its own parameter; a null is sent as a typed null, so the column's type decides.
    private static NpgsqlBatchCommand Command(string sql, params object?[] values)
    {
        var command = new NpgsqlBatchCommand(sql);

        foreach (var value in values)
        {
            command.Parameters.Add(new NpgsqlParameter { Value = value ?? DBNull.Value });
        }

        return command;
    }
}
