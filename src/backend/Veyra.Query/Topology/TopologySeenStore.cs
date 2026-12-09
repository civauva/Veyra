using Npgsql;

namespace Veyra.Query.Topology;

/// <summary>
/// Every block the map has seen, in <c>query.topology_seen</c> (ADR 0074). The map read remembers the blocks it
/// drew and answers every block remembered. It writes a block only when it is new, when its host, column, or label
/// changed, or when its last sighting is more than an hour old, so a map refreshed every few seconds costs one small
/// read. It reads only the blocks seen in the last 7 days, those it draws, and those with a place, by index.
/// </summary>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
internal sealed class TopologySeenStore(NpgsqlDataSource dataSource)
{
    /// <summary>How stale a block's last sighting may grow before a read writes it again.</summary>
    public static readonly TimeSpan Refresh = TimeSpan.FromHours(1);

    /// <summary>Remembers the blocks a read drew, and answers the blocks the map may show as quiet.</summary>
    /// <param name="drawn">
    /// The blocks the read drew; declared and quiet ones are not sightings and are left out.
    /// </param>
    /// <param name="seenAt">When the drawn blocks were seen: the window's end, or now when it ends later.</param>
    /// <param name="now">The time of the read.</param>
    /// <param name="placed">The blocks with a place, remembered however long ago they were seen.</param>
    /// <param name="cancellationToken">Cancels the work.</param>
    /// <returns>The blocks remembered, with this read's sightings, and since when blocks are remembered.</returns>
    public async Task<SeenRead> KeepAsync(
        IEnumerable<TopologyNodeResponse> drawn,
        DateTimeOffset seenAt,
        DateTimeOffset now,
        IEnumerable<string> placed,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(drawn);
        ArgumentNullException.ThrowIfNull(placed);

        var sighted = drawn.Where(node => !node.Declared && !node.Quiet).ToList();
        var wanted = sighted.Select(node => node.Id).Concat(placed).Distinct(StringComparer.Ordinal).ToArray();

        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        var (known, since) = await ReadAsync(connection, now - TopologyQuiet.Kept, wanted, cancellationToken);
        var stale = new List<SeenBlock>();

        foreach (var node in sighted)
        {
            var block = new SeenBlock(
                node.Id,
                node.Kind,
                node.Name,
                node.Environment,
                node.Column,
                node.Host,
                node.Label,
                node.Href,
                seenAt,
                seenAt);

            if (!known.TryGetValue(node.Id, out var was))
            {
                stale.Add(block);
                known[node.Id] = block;
                continue;
            }

            var current = block with
            {
                FirstSeen = was.FirstSeen < seenAt ? was.FirstSeen : seenAt,
                LastSeen = was.LastSeen > seenAt ? was.LastSeen : seenAt,
            };

            if (seenAt - was.LastSeen > Refresh || was.Host != block.Host || was.Column != block.Column
                || was.Label != block.Label || was.Href != block.Href)
            {
                stale.Add(current);
            }

            known[node.Id] = current;
        }

        if (stale.Count > 0)
        {
            // In one order, so two reads writing the same blocks at once never wait on each other in a circle.
            stale.Sort((a, b) => string.CompareOrdinal(a.NodeId, b.NodeId));
            await WriteAsync(connection, stale, cancellationToken);
        }

        var first = known.Values.Select(block => (DateTimeOffset?)block.FirstSeen).Min();

        return new SeenRead([.. known.Values], since is null || (first is not null && first < since) ? first : since);
    }

    private static async Task<(Dictionary<string, SeenBlock> Known, DateTimeOffset? Since)> ReadAsync(
        NpgsqlConnection connection,
        DateTimeOffset after,
        string[] wanted,
        CancellationToken cancellationToken)
    {
        var known = new Dictionary<string, SeenBlock>(StringComparer.Ordinal);

        await using var batch = new NpgsqlBatch(connection);
        var blocks = new NpgsqlBatchCommand(
            """
            SELECT node_id, kind, name, environment, map_column, host, label, href, first_seen_at, seen_at
            FROM query.topology_seen
            WHERE seen_at > $1
            UNION
            SELECT node_id, kind, name, environment, map_column, host, label, href, first_seen_at, seen_at
            FROM query.topology_seen
            WHERE node_id = ANY($2)
            """);
        blocks.Parameters.Add(new NpgsqlParameter { Value = after });
        blocks.Parameters.Add(new NpgsqlParameter { Value = wanted });
        batch.BatchCommands.Add(blocks);
        batch.BatchCommands.Add(new NpgsqlBatchCommand("SELECT min(first_seen_at) FROM query.topology_seen"));
        await using var reader = await batch.ExecuteReaderAsync(cancellationToken);

        while (await reader.ReadAsync(cancellationToken))
        {
            var block = new SeenBlock(
                reader.GetString(0),
                reader.GetString(1),
                reader.GetString(2),
                reader.IsDBNull(3) ? null : reader.GetString(3),
                reader.GetString(4),
                reader.IsDBNull(5) ? null : reader.GetString(5),
                reader.GetString(6),
                reader.IsDBNull(7) ? null : reader.GetString(7),
                reader.GetFieldValue<DateTimeOffset>(8),
                reader.GetFieldValue<DateTimeOffset>(9));
            known[block.NodeId] = block;
        }

        await reader.NextResultAsync(cancellationToken);
        await reader.ReadAsync(cancellationToken);
        DateTimeOffset? since = reader.IsDBNull(0) ? null : reader.GetFieldValue<DateTimeOffset>(0);

        return (known, since);
    }

    // One statement for every block written. Two reads at once may both write a block; the first sighting kept is the
    // earlier one and the last the later one, so the answer is the same either way.
    private static async Task WriteAsync(
        NpgsqlConnection connection,
        IReadOnlyList<SeenBlock> blocks,
        CancellationToken cancellationToken)
    {
        await using var command = new NpgsqlCommand(
            """
            INSERT INTO query.topology_seen
                (node_id, kind, name, environment, map_column, host, label, href, first_seen_at, seen_at)
            SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[],
                $8::text[], $9::timestamptz[], $10::timestamptz[])
            ON CONFLICT (node_id) DO UPDATE SET
                kind = excluded.kind,
                name = excluded.name,
                environment = excluded.environment,
                map_column = excluded.map_column,
                host = excluded.host,
                label = excluded.label,
                href = excluded.href,
                first_seen_at = LEAST(query.topology_seen.first_seen_at, excluded.first_seen_at),
                seen_at = GREATEST(query.topology_seen.seen_at, excluded.seen_at)
            """,
            connection);

        command.Parameters.Add(new NpgsqlParameter { Value = blocks.Select(block => block.NodeId).ToArray() });
        command.Parameters.Add(new NpgsqlParameter { Value = blocks.Select(block => block.Kind).ToArray() });
        command.Parameters.Add(new NpgsqlParameter { Value = blocks.Select(block => block.Name).ToArray() });
        command.Parameters.Add(new NpgsqlParameter { Value = blocks.Select(block => block.Environment).ToArray() });
        command.Parameters.Add(new NpgsqlParameter { Value = blocks.Select(block => block.Column).ToArray() });
        command.Parameters.Add(new NpgsqlParameter { Value = blocks.Select(block => block.Host).ToArray() });
        command.Parameters.Add(new NpgsqlParameter { Value = blocks.Select(block => block.Label).ToArray() });
        command.Parameters.Add(new NpgsqlParameter { Value = blocks.Select(block => block.Href).ToArray() });
        command.Parameters.Add(new NpgsqlParameter { Value = blocks.Select(block => block.FirstSeen).ToArray() });
        command.Parameters.Add(new NpgsqlParameter { Value = blocks.Select(block => block.LastSeen).ToArray() });

        await command.ExecuteNonQueryAsync(cancellationToken);
    }
}
