using Npgsql;
using NpgsqlTypes;

namespace Veyra.Storage.Logs;

/// <summary>
/// The values the group counts keep per hour (ADR 0060, section 8), so a property with endless values, such as a
/// request id, keeps at most <see cref="MostPerHour"/> rows an hour per service, environment, and name; the lines of
/// further values are counted as "other".
/// </summary>
/// <remarks>
/// The log writer holds one, in memory, so admitting a value costs nothing after the first batch of an hour. An hour
/// it has not seen is read from the table first, so a restart does not admit 1,000 more. A batch whose transaction
/// fails leaves its values here: the hour then keeps a few less, never more. Hours more than two before the newest
/// are forgotten; a late line of one reads it again.
/// </remarks>
internal sealed class LogGroupValues
{
    /// <summary>How many values an hour keeps per service, environment, dimension, and name.</summary>
    public const int MostPerHour = 1_000;

    private const string _read =
        """
        SELECT kept.hour, kept.environment, kept.service_name, kept.dimension, kept.name, kept.value
        FROM unnest($1::timestamptz[], $2::text[], $3::text[], $4::smallint[], $5::text[])
            AS wanted (hour, environment, service_name, dimension, name)
        JOIN storage.log_group_count_hour AS kept
            ON kept.dimension = wanted.dimension
            AND kept.name = wanted.name
            AND kept.hour = wanted.hour
            AND kept.service_name = wanted.service_name
            AND kept.environment IS NOT DISTINCT FROM wanted.environment
        WHERE kept.value IS NOT NULL
        """;

    private static readonly TimeSpan _remembered = TimeSpan.FromHours(2);

    private readonly Lock _lock = new();
    private readonly Dictionary<LogGroupKey, HashSet<string>> _hours = [];
    private DateTimeOffset _newest = DateTimeOffset.MinValue;

    /// <summary>
    /// Admits a batch's values: a value the hour keeps already, or one more while it keeps fewer than the most, stays;
    /// any other becomes <see langword="null"/>, "other".
    /// </summary>
    /// <param name="connection">The writer's connection, inside its open transaction.</param>
    /// <param name="values">The batch's distinct values per hour and name.</param>
    /// <param name="cancellationToken">Cancels the read of hours not seen yet.</param>
    /// <returns>Each value of the batch and what it is counted as.</returns>
    public async Task<IReadOnlyDictionary<(LogGroupKey Key, string Value), string?>> AdmitAsync(
        NpgsqlConnection connection,
        IReadOnlyCollection<(LogGroupKey Key, string Value)> values,
        CancellationToken cancellationToken)
    {
        List<LogGroupKey> unseen;

        lock (_lock)
        {
            unseen = [.. values.Select(value => value.Key).Distinct().Where(key => !_hours.ContainsKey(key))];
        }

        var read = unseen.Count == 0 ? [] : await ReadAsync(connection, unseen, cancellationToken);
        var admitted = new Dictionary<(LogGroupKey, string), string?>();

        lock (_lock)
        {
            foreach (var key in unseen)
            {
                if (!_hours.TryGetValue(key, out var kept))
                {
                    kept = new HashSet<string>(StringComparer.Ordinal);
                    _hours[key] = kept;
                }

                kept.UnionWith(read.GetValueOrDefault(key, []));
            }

            // Values in their order, so the same batch admits the same values.
            foreach (var (key, value) in values.OrderBy(value => value.Value, StringComparer.Ordinal))
            {
                var kept = _hours[key];
                var stays = kept.Contains(value) || (kept.Count < MostPerHour && kept.Add(value));
                admitted[(key, value)] = stays ? value : null;
            }

            Forget(values.Select(value => value.Key.Hour));
        }

        return admitted;
    }

    private static async Task<Dictionary<LogGroupKey, List<string>>> ReadAsync(
        NpgsqlConnection connection,
        IReadOnlyList<LogGroupKey> keys,
        CancellationToken cancellationToken)
    {
        await using var command = new NpgsqlCommand(_read, connection);
        command.Parameters.AddWithValue(keys.Select(key => key.Hour).ToArray());
        command.Parameters.Add(new NpgsqlParameter
        {
            NpgsqlDbType = NpgsqlDbType.Array | NpgsqlDbType.Text,
            Value = keys.Select(key => key.Environment).ToArray(),
        });
        command.Parameters.AddWithValue(keys.Select(key => key.ServiceName).ToArray());
        command.Parameters.AddWithValue(keys.Select(key => key.Dimension).ToArray());
        command.Parameters.AddWithValue(keys.Select(key => key.Name).ToArray());

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var read = new Dictionary<LogGroupKey, List<string>>();

        while (await reader.ReadAsync(cancellationToken))
        {
            var key = new LogGroupKey(
                reader.GetFieldValue<DateTimeOffset>(0),
                reader.IsDBNull(1) ? null : reader.GetString(1),
                reader.GetString(2),
                reader.GetInt16(3),
                reader.GetString(4));

            if (!read.TryGetValue(key, out var values))
            {
                values = [];
                read[key] = values;
            }

            values.Add(reader.GetString(5));
        }

        return read;
    }

    private void Forget(IEnumerable<DateTimeOffset> hours)
    {
        var newest = hours.DefaultIfEmpty(_newest).Max();

        if (newest <= _newest)
        {
            return;
        }

        _newest = newest;

        foreach (var key in _hours.Keys.Where(key => key.Hour < newest - _remembered).ToList())
        {
            _hours.Remove(key);
        }
    }
}
