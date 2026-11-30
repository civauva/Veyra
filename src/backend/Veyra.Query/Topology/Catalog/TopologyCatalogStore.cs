using Npgsql;

namespace Veyra.Query.Topology.Catalog;

/// <summary>
/// The hand-made part of the topology in the query schema (VEY-125, ADR 0043): read whole, and replaced whole in one
/// transaction, so a Save never leaves half a map and every reader sees the same one.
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
        var systems = new List<TopologySystem>();
        var nodes = new List<TopologyNodeSetting>();
        var edges = new List<TopologyDeclaredEdge>();

        await using (var command = new NpgsqlCommand(
            "SELECT id, name, criticality FROM query.topology_system ORDER BY name",
            connection))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                systems.Add(new TopologySystem(reader.GetString(0), reader.GetString(1), Optional(reader, 2)));
            }
        }

        await using (var command = new NpgsqlCommand(
            """
            SELECT node_id, system_id, criticality, pinned_x, pinned_y, hidden
            FROM query.topology_node ORDER BY node_id
            """,
            connection))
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
                    reader.GetBoolean(5)));
            }
        }

        await using (var command = new NpgsqlCommand(
            """
            SELECT from_node, to_node, kind, criticality, note
            FROM query.topology_edge ORDER BY from_node, to_node, kind
            """,
            connection))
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

        return new TopologyCatalog(systems, nodes, edges);
    }

    /// <summary>Replaces the catalog with a new one, which <see cref="TopologyCatalogRules"/> accepted.</summary>
    /// <param name="catalog">The new catalog.</param>
    /// <param name="savedBy">Who saved it.</param>
    /// <param name="cancellationToken">Cancels the save.</param>
    /// <returns>A task that completes when it is saved.</returns>
    public async Task ReplaceAsync(TopologyCatalog catalog, string savedBy, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(catalog);

        var now = clock.GetUtcNow();
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);
        await using var batch = new NpgsqlBatch(connection, transaction);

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
                    (node_id, system_id, criticality, pinned_x, pinned_y, hidden, updated_at)
                VALUES ($1, $2, $3, $4, $5, $6, $7)
                """,
                node.Id,
                node.System,
                node.Criticality,
                node.Pinned?.X,
                node.Pinned?.Y,
                node.Hidden,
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

        batch.BatchCommands.Add(Command(
            """
            INSERT INTO query.topology_saved (id, saved_at, saved_by) VALUES (1, $1, $2)
            ON CONFLICT (id) DO UPDATE SET saved_at = excluded.saved_at, saved_by = excluded.saved_by
            """,
            now,
            savedBy));

        await batch.ExecuteNonQueryAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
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
