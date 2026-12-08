using Npgsql;
using NpgsqlTypes;
using Veyra.Core.Topology;

namespace Veyra.Storage.Calls;

/// <summary>Reads the calls counted per minute (VEY-125, ADR 0043), added up over a window.</summary>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
internal sealed class CallCountStore(NpgsqlDataSource dataSource) : ICallCounts
{
    /// <inheritdoc />
    public async Task<IReadOnlyList<CallCount>> ListAsync(
        DateTimeOffset windowStart,
        DateTimeOffset windowEnd,
        IReadOnlyList<string>? environments,
        CancellationToken cancellationToken)
    {
        // The buckets are added up element by element across the window's minutes.
        await using var command = dataSource.CreateCommand(
            """
            SELECT environment, service, target_kind, target, sum(calls)::bigint, sum(errors)::bigint,
                   ARRAY(SELECT sum(b)::bigint FROM unnest(array_agg(buckets)) WITH ORDINALITY AS u(b, i)
                         GROUP BY (i - 1) % 14 ORDER BY (i - 1) % 14)
            FROM storage.call_minute
            WHERE minute >= date_trunc('minute', $1) AND minute < $2
              AND ($3::text[] IS NULL OR environment = ANY($3))
            GROUP BY environment, service, target_kind, target
            """);
        command.Parameters.Add(new NpgsqlParameter { Value = windowStart });
        command.Parameters.Add(new NpgsqlParameter { Value = windowEnd });
        command.Parameters.Add(
            new NpgsqlParameter<string[]?>
            {
                TypedValue = environments?.ToArray(),
                NpgsqlDbType = NpgsqlDbType.Array | NpgsqlDbType.Text,
            });

        var calls = new List<CallCount>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        while (await reader.ReadAsync(cancellationToken))
        {
            calls.Add(new CallCount(
                reader.IsDBNull(0) ? null : reader.GetString(0),
                reader.GetString(1),
                (CallTargetKind)reader.GetInt16(2),
                reader.GetString(3),
                reader.GetInt64(4),
                reader.GetInt64(5),
                CallCounts.Percentile95(reader.GetFieldValue<long[]>(6))));
        }

        return calls;
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<ServiceHost>> ListHostsAsync(
        DateTimeOffset since,
        IReadOnlyList<string>? environments,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            SELECT environment, service, host, last_seen
            FROM storage.service_host
            WHERE last_seen >= $1 AND ($2::text[] IS NULL OR environment = ANY($2))
            """);
        command.Parameters.Add(new NpgsqlParameter { Value = since });
        command.Parameters.Add(
            new NpgsqlParameter<string[]?>
            {
                TypedValue = environments?.ToArray(),
                NpgsqlDbType = NpgsqlDbType.Array | NpgsqlDbType.Text,
            });

        var hosts = new List<ServiceHost>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        while (await reader.ReadAsync(cancellationToken))
        {
            hosts.Add(new ServiceHost(
                reader.IsDBNull(0) ? null : reader.GetString(0),
                reader.GetString(1),
                reader.GetString(2),
                reader.GetFieldValue<DateTimeOffset>(3)));
        }

        return hosts;
    }

    /// <inheritdoc />
    public async Task<CallFlow> ReadFlowAsync(
        DateTimeOffset windowStart,
        DateTimeOffset windowEnd,
        IReadOnlyList<CallKey> keys,
        TimeSpan stepLength,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(keys);

        var seconds = Math.Max(60, (long)stepLength.TotalSeconds);
        var start = new DateTimeOffset(
            windowStart.UtcTicks - windowStart.UtcTicks % TimeSpan.TicksPerMinute,
            TimeSpan.Zero);

        // The minutes of the keys, joined by their whole key, added up per step with their buckets element by element.
        await using var command = dataSource.CreateCommand(
            """
            WITH keys AS (
                SELECT * FROM unnest($3::text[], $4::text[], $5::smallint[], $6::text[])
                    AS k(environment, service, kind, target))
            SELECT floor(extract(epoch FROM (c.minute - $1)) / $7)::bigint AS step,
                   sum(c.calls)::bigint, sum(c.errors)::bigint,
                   ARRAY(SELECT sum(b)::bigint FROM unnest(array_agg(c.buckets)) WITH ORDINALITY AS u(b, i)
                         GROUP BY (i - 1) % 14 ORDER BY (i - 1) % 14)
            FROM storage.call_minute c
            JOIN keys k ON c.service = k.service AND c.target_kind = k.kind AND c.target = k.target
                       AND c.environment IS NOT DISTINCT FROM k.environment
            WHERE c.minute >= $1 AND c.minute < $2
            GROUP BY 1
            ORDER BY 1
            """);
        command.Parameters.Add(new NpgsqlParameter { Value = start });
        command.Parameters.Add(new NpgsqlParameter { Value = windowEnd });
        AddKeys(command, keys);
        command.Parameters.Add(new NpgsqlParameter { Value = (double)seconds });

        var steps = new List<CallStep>();
        var total = new long[CallCounts.Bounds.Length + 1];
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        while (await reader.ReadAsync(cancellationToken))
        {
            var buckets = reader.GetFieldValue<long[]>(3);

            for (var index = 0; index < total.Length && index < buckets.Length; index++)
            {
                total[index] += buckets[index];
            }

            steps.Add(new CallStep(
                start.AddSeconds(reader.GetInt64(0) * seconds),
                reader.GetInt64(1),
                reader.GetInt64(2),
                CallCounts.Percentile95(buckets)));
        }

        return new CallFlow(
            steps.Sum(one => one.Calls),
            steps.Sum(one => one.Errors),
            CallCounts.Percentile95(total),
            steps);
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<CallSample>> ListSamplesAsync(
        DateTimeOffset windowStart,
        DateTimeOffset windowEnd,
        IReadOnlyList<CallKey> keys,
        bool failed,
        int limit,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(keys);

        await using var command = dataSource.CreateCommand(
            """
            WITH keys AS (
                SELECT * FROM unnest($3::text[], $4::text[], $5::smallint[], $6::text[])
                    AS k(environment, service, kind, target))
            SELECT s.start, s.trace_id, s.span_id, s.duration_ms, s.failed, s.name, s.summarized, s.route, s.status,
                   s.message
            FROM storage.call_sample s
            JOIN keys k ON s.service = k.service AND s.target_kind = k.kind AND s.target = k.target
                       AND s.environment IS NOT DISTINCT FROM k.environment
            WHERE s.minute >= date_trunc('minute', $1) AND s.minute < $2 AND s.sample = $7
            ORDER BY CASE WHEN $7 = 1 THEN extract(epoch FROM s.start) ELSE s.duration_ms END DESC
            LIMIT $8
            """);
        command.Parameters.Add(new NpgsqlParameter { Value = windowStart });
        command.Parameters.Add(new NpgsqlParameter { Value = windowEnd });
        AddKeys(command, keys);
        command.Parameters.Add(new NpgsqlParameter { Value = (short)(failed ? 1 : 0) });
        command.Parameters.Add(new NpgsqlParameter { Value = Math.Max(0, limit) });

        var samples = new List<CallSample>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        while (await reader.ReadAsync(cancellationToken))
        {
            samples.Add(new CallSample(
                reader.GetFieldValue<DateTimeOffset>(0),
                reader.GetString(1),
                reader.GetString(2),
                reader.GetDouble(3),
                reader.GetBoolean(4),
                reader.GetString(5),
                reader.GetBoolean(6),
                reader.IsDBNull(7) ? null : reader.GetString(7),
                reader.IsDBNull(8) ? null : reader.GetString(8),
                reader.IsDBNull(9) ? null : reader.GetString(9)));
        }

        return samples;
    }

    // The keys as four arrays, $3 to $6, which the queries unnest side by side.
    private static void AddKeys(NpgsqlCommand command, IReadOnlyList<CallKey> keys)
    {
        command.Parameters.Add(Texts(keys.Select(key => key.Environment)));
        command.Parameters.Add(Texts(keys.Select(key => (string?)key.Service)));
        command.Parameters.Add(new NpgsqlParameter { Value = keys.Select(key => (short)key.Kind).ToArray() });
        command.Parameters.Add(Texts(keys.Select(key => (string?)key.Target)));
    }

    private static NpgsqlParameter Texts(IEnumerable<string?> values) => new()
    {
        NpgsqlDbType = NpgsqlDbType.Array | NpgsqlDbType.Text,
        Value = values.ToArray(),
    };
}
