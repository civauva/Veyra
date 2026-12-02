using Npgsql;
using Veyra.Core.Traces;

namespace Veyra.Alerting.NPlusOne;

/// <summary>
/// Reads and writes the stored N+1 findings in the alerting schema (VEY-99, ADR 0039): one row a service, environment,
/// route, and statement, from the first read that found it to the latest.
/// </summary>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
internal sealed class NPlusOneFindingStore(NpgsqlDataSource dataSource)
{
    /// <summary>How long a finding is kept after a read last found it, as long as resolved alerts are.</summary>
    public static readonly TimeSpan Kept = TimeSpan.FromDays(90);

    /// <summary>The longest statement kept; a longer one is cut, so the key stays small enough to index.</summary>
    public const int MaxStatement = 500;

    private const string _upsert = """
        INSERT INTO alerting.n_plus_one_finding
            (environment, service, method, route, statement, first_seen, last_seen, most_calls, latest_calls, reads)
        VALUES ($1, $2, $3, $4, $5, $6, $6, $7, $7, 1)
        ON CONFLICT (service, environment, method, route, statement) DO UPDATE SET
            last_seen = excluded.last_seen,
            most_calls = GREATEST(n_plus_one_finding.most_calls, excluded.most_calls),
            latest_calls = excluded.latest_calls,
            reads = n_plus_one_finding.reads + 1,
            came_back_at = CASE
                WHEN n_plus_one_finding.gone_at IS NULL THEN n_plus_one_finding.came_back_at
                ELSE excluded.last_seen
            END,
            gone_at = NULL
        """;

    // A finding of the service that this read did not find again is gone; one this read found has its time.
    private const string _gone = """
        UPDATE alerting.n_plus_one_finding SET gone_at = $3
        WHERE service = $2 AND environment = $1 AND gone_at IS NULL AND last_seen < $3
        """;

    private const string _list = """
        SELECT environment, service, method, route, statement, first_seen, last_seen, most_calls, latest_calls, reads,
               gone_at, came_back_at
        FROM alerting.n_plus_one_finding
        WHERE service = $1 AND ($2::text[] IS NULL OR environment = ANY($2)) AND last_seen >= $3 AND first_seen <= $4
        ORDER BY gone_at IS NULL DESC, last_seen DESC, most_calls DESC, route, statement
        LIMIT $5
        """;

    /// <summary>
    /// Records one read of a service: each repeated statement is found again or for the first time, and every other
    /// finding of the service in that environment is gone. One transaction, so a finding is never half recorded.
    /// </summary>
    /// <param name="environment">The service's environment, or <see langword="null"/>.</param>
    /// <param name="service">The service that was read.</param>
    /// <param name="repeated">The statements one request ran often enough, as the read found them.</param>
    /// <param name="now">The time of the read.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>A task that completes when the read is recorded.</returns>
    public async Task RecordAsync(
        string? environment,
        string service,
        IReadOnlyList<RouteCall> repeated,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(repeated);

        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);
        await using var batch = new NpgsqlBatch(connection, transaction);

        foreach (var call in repeated)
        {
            batch.BatchCommands.Add(Command(
                _upsert,
                environment ?? string.Empty,
                service,
                call.Method ?? string.Empty,
                call.Route,
                Cut(call.Target),
                now,
                call.MostPerRequest));
        }

        batch.BatchCommands.Add(Command(_gone, environment ?? string.Empty, service, now));
        await batch.ExecuteNonQueryAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
    }

    /// <summary>
    /// Lists a service's findings that were found in a window: those still found first, then the newest, then those
    /// with the most calls in one request.
    /// </summary>
    /// <param name="query">The service, its environment, the window, and the most findings.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The findings.</returns>
    public async Task<IReadOnlyList<NPlusOneFinding>> ListAsync(
        NPlusOneFindingQuery query,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(query);

        await using var command = dataSource.CreateCommand(_list);
        command.Parameters.Add(new NpgsqlParameter { Value = query.Service });
        command.Parameters.Add(new NpgsqlParameter<string[]?>
        {
            TypedValue = query.Environments?.ToArray(),
            NpgsqlDbType = NpgsqlTypes.NpgsqlDbType.Array | NpgsqlTypes.NpgsqlDbType.Text,
        });
        command.Parameters.Add(new NpgsqlParameter { Value = query.From });
        command.Parameters.Add(new NpgsqlParameter { Value = query.To });
        command.Parameters.Add(new NpgsqlParameter { Value = query.Limit });

        return await ReadAsync(command, cancellationToken);
    }

    /// <summary>
    /// Counts the findings of every service that began in a window or came back in it, and lists the busiest, for the
    /// weekly digest (VEY-123). Both were found in the window, so the read starts from those seen since its start.
    /// </summary>
    /// <param name="from">The start of the window.</param>
    /// <param name="to">Its end.</param>
    /// <param name="limit">The most findings to list.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>How many, and the busiest, the most calls in one request first.</returns>
    public async Task<NPlusOneWeek> ListFoundInAsync(
        DateTimeOffset from,
        DateTimeOffset to,
        int limit,
        CancellationToken cancellationToken)
    {
        const string Where = """
            last_seen >= $1
            AND ((first_seen >= $1 AND first_seen < $2) OR (came_back_at >= $1 AND came_back_at < $2))
            """;

        await using var count = dataSource.CreateCommand(
            $"SELECT count(*)::int FROM alerting.n_plus_one_finding WHERE {Where}");
        count.Parameters.Add(new NpgsqlParameter { Value = from });
        count.Parameters.Add(new NpgsqlParameter { Value = to });
        var found = (int)(await count.ExecuteScalarAsync(cancellationToken) ?? 0);

        await using var list = dataSource.CreateCommand(
            $"""
            SELECT environment, service, method, route, statement, first_seen, last_seen, most_calls, latest_calls,
                   reads, gone_at, came_back_at
            FROM alerting.n_plus_one_finding
            WHERE {Where}
            ORDER BY most_calls DESC, service, route, statement
            LIMIT $3
            """);
        list.Parameters.Add(new NpgsqlParameter { Value = from });
        list.Parameters.Add(new NpgsqlParameter { Value = to });
        list.Parameters.Add(new NpgsqlParameter { Value = limit });

        return new NPlusOneWeek(found, await ReadAsync(list, cancellationToken));
    }

    /// <summary>Deletes the findings no read has found since a time.</summary>
    /// <param name="before">Findings last found before this are deleted.</param>
    /// <param name="cancellationToken">Cancels the delete.</param>
    /// <returns>How many were deleted.</returns>
    public async Task<int> DeleteBeforeAsync(DateTimeOffset before, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            "DELETE FROM alerting.n_plus_one_finding WHERE last_seen < $1");
        command.Parameters.Add(new NpgsqlParameter { Value = before });

        return await command.ExecuteNonQueryAsync(cancellationToken);
    }

    private static string Cut(string statement) =>
        statement.Length <= MaxStatement ? statement : string.Concat(statement.AsSpan(0, MaxStatement - 1), "…");

    private static string? Blank(string value) => value.Length == 0 ? null : value;

    private static NpgsqlBatchCommand Command(string sql, params object[] values)
    {
        var command = new NpgsqlBatchCommand(sql);

        foreach (var value in values)
        {
            command.Parameters.Add(new NpgsqlParameter { Value = value });
        }

        return command;
    }

    private static async Task<List<NPlusOneFinding>> ReadAsync(NpgsqlCommand command, CancellationToken cancellationToken)
    {
        var findings = new List<NPlusOneFinding>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        while (await reader.ReadAsync(cancellationToken))
        {
            findings.Add(new NPlusOneFinding(
                Blank(reader.GetString(0)),
                reader.GetString(1),
                Blank(reader.GetString(2)),
                reader.GetString(3),
                reader.GetString(4),
                reader.GetFieldValue<DateTimeOffset>(5),
                reader.GetFieldValue<DateTimeOffset>(6),
                reader.GetInt32(7),
                reader.GetInt32(8),
                reader.GetInt32(9),
                reader.IsDBNull(10) ? null : reader.GetFieldValue<DateTimeOffset>(10),
                reader.IsDBNull(11) ? null : reader.GetFieldValue<DateTimeOffset>(11)));
        }

        return findings;
    }
}
