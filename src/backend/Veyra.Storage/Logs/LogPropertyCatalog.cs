using System.Globalization;
using System.Text;
using System.Text.Json;
using Npgsql;
using NpgsqlTypes;
using Veyra.Core.LogQueries;
using Veyra.Core.Telemetry;
using Veyra.Storage.Schema;

namespace Veyra.Storage.Logs;

/// <summary>
/// The property catalog (ADR 0060, section 8), <c>storage.log_property_hour</c>: per hour, environment, and block, the
/// names of the attributes the records carried, how many records carried each, and up to 20 of their newest values.
/// The log writer adds each batch in the transaction that stores it; the query bar's suggestions read only this.
/// </summary>
/// <remarks>
/// A batch adds one row per hour, block, and name, so the writer's cost grows with the names a batch holds, not its
/// records. A value longer than <see cref="LongestValue"/>, such as a stack trace, is not kept: nobody types it.
/// </remarks>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
internal sealed class LogPropertyCatalog(NpgsqlDataSource dataSource) : ILogPropertyCatalog
{
    /// <summary>How many values each row keeps, the newest first.</summary>
    public const int ValuesKept = 20;

    /// <summary>The longest value kept.</summary>
    public const int LongestValue = 100;

    // The new values go first and repeat values keep their first place, so a row keeps the newest it has seen.
    private const string _upsert =
        """
        INSERT INTO storage.log_property_hour AS catalog
            (hour, environment, service_name, block_kind, name, records, "values")
        SELECT hour, environment, service_name, block_kind, name, records,
               ARRAY(SELECT jsonb_array_elements_text(kept::jsonb))
        FROM unnest($1::timestamptz[], $2::text[], $3::text[], $4::smallint[], $5::text[], $6::bigint[], $7::text[])
            AS row (hour, environment, service_name, block_kind, name, records, kept)
        ON CONFLICT (hour, service_name, block_kind, name, environment) DO UPDATE SET
            records = catalog.records + excluded.records,
            "values" = ARRAY(
                SELECT value
                FROM unnest(excluded."values" || catalog."values") WITH ORDINALITY AS kept (value, place)
                GROUP BY value
                ORDER BY min(place)
                LIMIT 20)
        """;

    /// <summary>Adds a batch's names and values to the catalog, in the transaction that stores it.</summary>
    /// <param name="connection">The connection that wrote the batch, inside its open transaction.</param>
    /// <param name="records">The batch.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>A task that completes when the catalog has the batch.</returns>
    public static async Task AddAsync(
        NpgsqlConnection connection,
        IReadOnlyList<LogRecord> records,
        CancellationToken cancellationToken)
    {
        var rows = new Dictionary<Key, Row>();

        // Newest first, so each row's values start with the newest of the batch.
        for (var index = records.Count - 1; index >= 0; index--)
        {
            var record = records[index];
            var hour = TimeBins.Floor(record.Timestamp, TimeSpan.FromHours(1));

            foreach (var (name, value) in record.Attributes)
            {
                var key = new Key(hour, record.Environment, record.ServiceName, (short)record.BlockKind, name);

                if (!rows.TryGetValue(key, out var row))
                {
                    row = new Row();
                    rows[key] = row;
                }

                row.Records++;

                if (value.Length <= LongestValue && row.Values.Count < ValuesKept && !row.Values.Contains(value))
                {
                    row.Values.Add(value);
                }
            }
        }

        if (rows.Count == 0)
        {
            return;
        }

        // In one order for every batch, so two writers lock the same rows in the same order and never deadlock.
        var ordered = rows
            .OrderBy(row => row.Key.Hour)
            .ThenBy(row => row.Key.ServiceName, StringComparer.Ordinal)
            .ThenBy(row => row.Key.Kind)
            .ThenBy(row => row.Key.Name, StringComparer.Ordinal)
            .ThenBy(row => row.Key.Environment, StringComparer.Ordinal)
            .ToList();

        await using var command = new NpgsqlCommand(_upsert, connection);
        command.Parameters.AddWithValue(ordered.Select(row => row.Key.Hour).ToArray());
        command.Parameters.Add(new NpgsqlParameter
        {
            NpgsqlDbType = NpgsqlDbType.Array | NpgsqlDbType.Text,
            Value = ordered.Select(row => row.Key.Environment).ToArray(),
        });
        command.Parameters.AddWithValue(ordered.Select(row => row.Key.ServiceName).ToArray());
        command.Parameters.AddWithValue(ordered.Select(row => row.Key.Kind).ToArray());
        command.Parameters.AddWithValue(ordered.Select(row => row.Key.Name).ToArray());
        command.Parameters.AddWithValue(ordered.Select(row => row.Value.Records).ToArray());
        command.Parameters.AddWithValue(ordered.Select(row => JsonSerializer.Serialize(row.Value.Values)).ToArray());

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<LogSuggestion>> NamesAsync(
        LogQuery window,
        string prefix,
        int limit,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(window);
        ArgumentNullException.ThrowIfNull(prefix);

        await using var command = new NpgsqlCommand();
        var sql = new StringBuilder(
            """
            SELECT name, sum(records)::bigint AS records
            FROM storage.log_property_hour
            WHERE hour >= $1 AND hour < $2 AND starts_with(lower(name), lower($3))
            """);
        command.Parameters.AddWithValue(Start(window));
        command.Parameters.AddWithValue(window.To);
        command.Parameters.AddWithValue(prefix);
        AppendScope(sql, command, window);
        command.Parameters.AddWithValue(limit);
        sql.Append(
            CultureInfo.InvariantCulture,
            $" GROUP BY name ORDER BY records DESC, name LIMIT ${command.Parameters.Count}");

        return await ReadAsync(command, sql, counted: true, cancellationToken);
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<LogSuggestion>> ValuesAsync(
        LogQuery window,
        string name,
        string prefix,
        int limit,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(window);
        ArgumentNullException.ThrowIfNull(name);
        ArgumentNullException.ThrowIfNull(prefix);

        await using var command = new NpgsqlCommand();
        var sql = new StringBuilder(
            """
            SELECT kept.value, max(hour) AS seen
            FROM storage.log_property_hour, unnest("values") AS kept (value)
            WHERE name = $1 AND hour >= $2 AND hour < $3 AND starts_with(lower(kept.value), lower($4))
            """);
        command.Parameters.AddWithValue(name);
        command.Parameters.AddWithValue(Start(window));
        command.Parameters.AddWithValue(window.To);
        command.Parameters.AddWithValue(prefix);
        AppendScope(sql, command, window);
        command.Parameters.AddWithValue(limit);
        sql.Append(
            CultureInfo.InvariantCulture,
            $" GROUP BY kept.value ORDER BY seen DESC, kept.value LIMIT ${command.Parameters.Count}");

        return await ReadAsync(command, sql, counted: false, cancellationToken);
    }

    // The hour the window's last day starts in, or the window's own start when it is shorter.
    private static DateTimeOffset Start(LogQuery window)
    {
        var reach = window.To - ILogPropertyCatalog.Reach;

        return TimeBins.Floor(reach > window.From ? reach : window.From, TimeSpan.FromHours(1));
    }

    // The services, environments, and blocks the window keeps to; its other filters do not apply to names.
    private static void AppendScope(StringBuilder sql, NpgsqlCommand command, LogQuery window)
    {
        if (window.Services is { Count: > 0 } services)
        {
            command.Parameters.AddWithValue(services.ToArray());
            sql.Append(CultureInfo.InvariantCulture, $" AND service_name = ANY(${command.Parameters.Count})");
        }

        if (window.Environments is { } environments)
        {
            command.Parameters.AddWithValue(environments.ToArray());
            sql.Append(CultureInfo.InvariantCulture, $" AND environment = ANY(${command.Parameters.Count})");
        }

        BlockConditions.Append(sql, command, window.Blocks, "block_kind", "service_name");
    }

    private async Task<IReadOnlyList<LogSuggestion>> ReadAsync(
        NpgsqlCommand command,
        StringBuilder sql,
        bool counted,
        CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        command.Connection = connection;
        command.CommandText = sql.ToString();

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var suggestions = new List<LogSuggestion>();

        while (await reader.ReadAsync(cancellationToken))
        {
            suggestions.Add(new LogSuggestion(reader.GetString(0), counted ? reader.GetInt64(1) : null));
        }

        return suggestions;
    }

    private readonly record struct Key(
        DateTimeOffset Hour,
        string? Environment,
        string ServiceName,
        short Kind,
        string Name);

    private sealed class Row
    {
        public long Records { get; set; }

        public List<string> Values { get; } = [];
    }
}
