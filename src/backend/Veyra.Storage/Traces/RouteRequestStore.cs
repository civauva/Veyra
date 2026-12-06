using System.Globalization;
using System.Text;
using Npgsql;
using NpgsqlTypes;
using Veyra.Core.Traces;

namespace Veyra.Storage.Traces;

/// <summary>
/// Reads one service's requests and what each called, for a route's own page (ADR 0058). Requests are read newest
/// first through the service's time index, at most a given number, and their calls through the trace index, so every
/// read is bounded by the requests it reads, never by how busy the window was.
/// </summary>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
internal sealed class RouteRequestStore(NpgsqlDataSource dataSource) : IRouteRequestSearch
{
    // Calls of a request can be stamped a little before it on a sender with a slower clock, or end after it; this much
    // on either side keeps the read to the days of the requests.
    private static readonly TimeSpan _margin = TimeSpan.FromMinutes(30);

    /// <inheritdoc />
    public async Task<IReadOnlyList<RouteRequest>> ListRequestsAsync(
        RouteRequestQuery query,
        int maxRead,
        CancellationToken cancellationToken)
    {
        await using var command = CreateRequestsCommand(query, maxRead);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var requests = new List<RouteRequest>();

        while (await reader.ReadAsync(cancellationToken))
        {
            requests.Add(new RouteRequest(
                Hex(reader, 0),
                Hex(reader, 1),
                reader.GetFieldValue<DateTimeOffset>(2),
                TimeSpan.FromMicroseconds(reader.GetInt64(3)),
                reader.GetInt16(4) == (short)SpanStatus.Error,
                !reader.IsDBNull(5)
                    && int.TryParse(reader.GetString(5), NumberStyles.Integer, CultureInfo.InvariantCulture, out var code)
                    ? code
                    : null,
                reader.IsDBNull(6) ? null : reader.GetString(6),
                reader.IsDBNull(7) ? null : reader.GetString(7)));
        }

        return requests;
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<RequestCall>> ListCallsAsync(
        string service,
        IReadOnlyList<RouteRequest> requests,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(requests);

        if (requests.Count == 0)
        {
            return [];
        }

        await using var command = CreateCallsCommand(service, requests);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var calls = new List<RequestCall>();

        while (await reader.ReadAsync(cancellationToken))
        {
            calls.Add(new RequestCall(
                Hex(reader, 0),
                reader.GetBoolean(1) ? RouteCallKind.Database : RouteCallKind.Http,
                reader.GetString(2),
                reader.IsDBNull(3) ? null : reader.GetString(3),
                reader.GetInt32(4),
                TimeSpan.FromMicroseconds(reader.GetInt64(5)),
                !reader.IsDBNull(6) && reader.GetBoolean(6)));
        }

        return calls;
    }

    /// <inheritdoc />
    public async Task<IReadOnlyDictionary<string, int>> CountSpansAsync(
        IReadOnlyCollection<string> traceIds,
        DateTimeOffset periodStart,
        DateTimeOffset periodEnd,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(traceIds);

        var counts = new Dictionary<string, int>(StringComparer.Ordinal);

        if (traceIds.Count == 0)
        {
            return counts;
        }

        await using var command = CreateSpanCountsCommand(traceIds, periodStart, periodEnd);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        while (await reader.ReadAsync(cancellationToken))
        {
            counts[Hex(reader, 0)] = reader.GetInt32(1);
        }

        return counts;
    }

    /// <summary>
    /// Builds the read of <see cref="ListRequestsAsync"/>: the service's server spans of the window, newest first
    /// through its time index, with the route, method, and filters as conditions.
    /// </summary>
    /// <param name="query">The window, the service, the route, and the filters.</param>
    /// <param name="maxRead">The most requests read.</param>
    /// <returns>The command; the caller disposes it.</returns>
    internal NpgsqlCommand CreateRequestsCommand(RouteRequestQuery query, int maxRead)
    {
        ArgumentNullException.ThrowIfNull(query);

        var command = dataSource.CreateCommand();
        var sql = new StringBuilder("service_name = $1 AND kind = 2 AND start_time >= $2 AND start_time < $3");
        command.Parameters.AddWithValue(query.Service);
        command.Parameters.AddWithValue(query.From);
        command.Parameters.AddWithValue(query.To);

        // A request without a route is listed as "(none)", as the routes of a service are (ADR 0035).
        if (query.Route is { } route)
        {
            sql.Append(Condition(command, "coalesce(attributes ->> 'http.route', '(none)') = {0}", route));
        }

        if (query.Method is { } method)
        {
            sql.Append(Condition(
                command,
                "coalesce(attributes ->> 'http.request.method', attributes ->> 'http.method') = {0}",
                method));
        }

        if (query.Environments is { } environments)
        {
            sql.Append(Condition(command, "environment = ANY({0})", environments.ToArray()));
        }

        // The blocks a person sees (ADR 0047): a request of a service they see, or from a host they see.
        BlockConditions.Append(sql, command, query.Blocks, "1", "service_name", host: "host_name");

        if (query.FailedOnly)
        {
            sql.Append(" AND status = 2");
        }

        if (query.MinDuration is { } min)
        {
            sql.Append(Condition(command, "duration_us >= {0}", (long)min.TotalMicroseconds));
        }

        if (query.MaxDuration is { } max)
        {
            sql.Append(Condition(command, "duration_us <= {0}", (long)max.TotalMicroseconds));
        }

        command.Parameters.AddWithValue(maxRead);
        command.CommandText =
            $"""
            SELECT trace_id, span_id, start_time, duration_us, status,
                   coalesce(attributes ->> 'http.response.status_code', attributes ->> 'http.status_code'),
                   coalesce(resource_attributes ->> 'service.instance.id', host_name),
                   environment
            FROM storage.span
            WHERE {sql}
            ORDER BY start_time DESC
            LIMIT ${command.Parameters.Count}
            """;

        return command;
    }

    /// <summary>
    /// Builds the read of <see cref="ListCallsAsync"/>: the service's own client spans of each request's trace while
    /// it ran, through the trace index, each with the service whose server span answered it, added up per target.
    /// </summary>
    /// <param name="service">The service whose client spans count.</param>
    /// <param name="requests">The requests.</param>
    /// <returns>The command; the caller disposes it.</returns>
    internal NpgsqlCommand CreateCallsCommand(string service, IReadOnlyList<RouteRequest> requests)
    {
        ArgumentNullException.ThrowIfNull(requests);

        var command = dataSource.CreateCommand();
        command.Parameters.AddWithValue(service);
        command.Parameters.Add(new NpgsqlParameter
        {
            NpgsqlDbType = NpgsqlDbType.Array | NpgsqlDbType.Bytea,
            Value = requests.Select(request => Convert.FromHexString(request.TraceId)).ToArray(),
        });
        command.Parameters.Add(new NpgsqlParameter
        {
            NpgsqlDbType = NpgsqlDbType.Array | NpgsqlDbType.Bytea,
            Value = requests.Select(request => Convert.FromHexString(request.SpanId)).ToArray(),
        });
        command.Parameters.AddWithValue(requests.Select(request => request.Start).ToArray());
        command.Parameters.AddWithValue(requests.Select(request => request.Start + request.Duration).ToArray());
        command.Parameters.AddWithValue(requests.Min(request => request.Start) - _margin);
        command.Parameters.AddWithValue(requests.Max(request => request.Start + request.Duration) + _margin);

        // As for the routes of a service (ADR 0035): a client span is a database call when it carries any database
        // attribute, and only the service's own client spans count, and only while the request ran. A call another
        // service answered is named by that service's server span, so the page says "payments-api · POST /charges".
        command.CommandText =
            """
            WITH requests AS (
                SELECT * FROM unnest($2::bytea[], $3::bytea[], $4::timestamptz[], $5::timestamptz[])
                    AS r(trace_id, span_id, starts_at, ends_at)),
            calls AS (
                SELECT r.span_id AS request, s.duration_us, d.database,
                       CASE WHEN d.database
                            THEN coalesce(s.attributes ->> 'db.query.summary', s.attributes ->> 'db.query.text',
                                          s.attributes ->> 'db.statement', s.name)
                            ELSE coalesce(callee.name, s.attributes ->> 'server.address', s.name) END AS target,
                       CASE WHEN d.database THEN NULL ELSE callee.service_name END AS service,
                       d.database AND s.attributes ? 'db.query.summary' AS summarized
                FROM requests r
                JOIN storage.span s ON s.trace_id = r.trace_id
                CROSS JOIN LATERAL (SELECT s.attributes ?| array['db.query.summary', 'db.query.text', 'db.statement',
                                                                 'db.system.name', 'db.system', 'db.operation.name']
                                           AS database) d
                LEFT JOIN LATERAL (
                    SELECT c.service_name, c.name
                    FROM storage.span c
                    WHERE c.trace_id = s.trace_id AND c.parent_span_id = s.span_id AND c.kind = 2
                      AND c.start_time >= $6 AND c.start_time < $7
                    LIMIT 1) callee ON NOT d.database
                WHERE s.kind = 3 AND s.service_name = $1
                  AND s.start_time >= r.starts_at AND s.start_time <= r.ends_at
                  AND s.start_time >= $6 AND s.start_time < $7)
            SELECT request, database, target, service, count(*)::int, sum(duration_us)::bigint, bool_and(summarized)
            FROM calls
            GROUP BY 1, 2, 3, 4
            """;

        return command;
    }

    /// <summary>Builds the read of <see cref="CountSpansAsync"/>: the counts of the days the traces fall on.</summary>
    /// <param name="traceIds">The trace IDs.</param>
    /// <param name="from">The start of the days to count.</param>
    /// <param name="to">The end of the days to count.</param>
    /// <returns>The command; the caller disposes it.</returns>
    internal NpgsqlCommand CreateSpanCountsCommand(
        IReadOnlyCollection<string> traceIds,
        DateTimeOffset from,
        DateTimeOffset to)
    {
        ArgumentNullException.ThrowIfNull(traceIds);

        var command = dataSource.CreateCommand(
            """
            SELECT trace_id, sum(spans)::int
            FROM storage.trace_spans
            WHERE trace_id = ANY($1) AND day >= $2 AND day < $3
            GROUP BY trace_id
            """);
        command.Parameters.Add(new NpgsqlParameter
        {
            NpgsqlDbType = NpgsqlDbType.Array | NpgsqlDbType.Bytea,
            Value = traceIds.Select(Convert.FromHexString).ToArray(),
        });

        // The days are midnight UTC; the margin finds a trace whose spans started on the day before or after.
        var first = (from - _margin).UtcDateTime.Date;
        command.Parameters.AddWithValue(new DateTimeOffset(first, TimeSpan.Zero));
        command.Parameters.AddWithValue(to + _margin);

        return command;
    }

    private static string Hex(NpgsqlDataReader reader, int ordinal) =>
        Convert.ToHexStringLower(reader.GetFieldValue<byte[]>(ordinal));

    private static string Condition(NpgsqlCommand command, string template, object value)
    {
        command.Parameters.AddWithValue(value);

        return " AND " + string.Format(CultureInfo.InvariantCulture, template, $"${command.Parameters.Count}");
    }
}
