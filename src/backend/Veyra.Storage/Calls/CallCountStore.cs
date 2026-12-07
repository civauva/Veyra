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
}
