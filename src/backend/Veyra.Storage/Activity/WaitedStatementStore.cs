using Npgsql;
using NpgsqlTypes;
using Veyra.Core.Activity;

namespace Veyra.Storage.Activity;

/// <summary>
/// Reads which statements waited on a server in a period from the live view's session reads (ADR 0020, ADR 0058). The
/// reads are found through the server's time index, the newest first and at most a given number, so a pick on the
/// waits by hour costs the same however busy the server was.
/// </summary>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
internal sealed class WaitedStatementStore(NpgsqlDataSource dataSource) : IWaitedStatements
{
    /// <summary>
    /// How far apart the agent reads the live view (ADR 0020): a read counts the wait it saw up to this much, so a long
    /// wait seen in many reads is not counted again in each.
    /// </summary>
    public static readonly TimeSpan ReadEvery = TimeSpan.FromSeconds(30);

    /// <summary>
    /// The server's waiting sessions of the period with a statement, or with a command SQL Server gives no query hash
    /// (BACKUP, RESTORE, DBCC; VEY-244), newest first and bounded, each counting at most the time between reads and keyed
    /// as <see cref="WaitedStatement.KeyOf"/> keys it; both reads start from it, so they see the same sessions.
    /// </summary>
    private static readonly string _waitedReads =
        $"""
        waited AS (
            SELECT sampled_at, session_id, query_hash, plan_hash, database_name, text, wait_type, wait_ms,
                   least(wait_ms, $5) AS counted_ms, blocked_by, command, program,
                   CASE WHEN query_hash <> '' THEN query_hash
                        ELSE '{WaitedStatement.CommandKey}' || command END AS statement_key
            FROM storage.{ActivityTables.Sessions}
            WHERE block_name = $1 AND sampled_at >= $2 AND sampled_at < $3
              AND session_id <> 0 AND wait_type <> '' AND (query_hash <> '' OR command <> '')
              AND ($4::text[] IS NULL OR wait_type = ANY($4))
            ORDER BY sampled_at DESC
            LIMIT $6)
        """;

    /// <inheritdoc />
    public async Task<WaitedStatements> ListAsync(
        string block,
        DateTimeOffset periodStart,
        DateTimeOffset periodEnd,
        IReadOnlyCollection<string>? waitTypes,
        int maxSamples,
        WaitedOrder order,
        IReadOnlyCollection<string>? queryHashes,
        int limit,
        CancellationToken cancellationToken)
    {
        await using var command = CreateCommand(
            block,
            periodStart,
            periodEnd,
            waitTypes,
            maxSamples,
            order,
            queryHashes,
            limit);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var statements = new List<WaitedStatement>();
        var read = 0;

        while (await reader.ReadAsync(cancellationToken))
        {
            read = reader.GetInt32(0);

            // A period without waits still answers one row, with how many reads were read.
            if (reader.IsDBNull(1))
            {
                continue;
            }

            statements.Add(new WaitedStatement(
                reader.GetString(1),
                reader.GetString(2),
                reader.GetString(3),
                reader.GetInt32(4),
                reader.GetInt32(5),
                TimeSpan.FromMilliseconds(reader.GetInt64(6)),
                TimeSpan.FromMilliseconds(reader.GetInt64(7)),
                [.. reader.GetFieldValue<string[]>(8).Where(hash => hash.Length > 0)],
                reader.GetFieldValue<string[]>(9),
                reader.IsDBNull(10)
                    ? null
                    : new WaitBlocker(
                        reader.GetInt32(10),
                        reader.GetString(11),
                        reader.GetString(12),
                        reader.GetString(13),
                        reader.GetString(14),
                        reader.GetInt32(15)),
                reader.GetString(16),
                reader.GetString(17)));
        }

        return new WaitedStatements(read, statements);
    }

    /// <inheritdoc />
    public async Task<IReadOnlyDictionary<string, TimeSpan>> WaitedAsync(
        string block,
        DateTimeOffset periodStart,
        DateTimeOffset periodEnd,
        IReadOnlyCollection<string>? waitTypes,
        int maxSamples,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            $"""
            WITH {_waitedReads}
            SELECT statement_key, sum(counted_ms)::bigint
            FROM waited
            GROUP BY statement_key
            """);
        AddReadParameters(command, block, periodStart, periodEnd, waitTypes, maxSamples);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var waited = new Dictionary<string, TimeSpan>(StringComparer.Ordinal);

        while (await reader.ReadAsync(cancellationToken))
        {
            waited[reader.GetString(0)] = TimeSpan.FromMilliseconds(reader.GetInt64(1));
        }

        return waited;
    }

    /// <summary>
    /// Builds the read: the server's waiting reads; the session each waited for in the same read; added up per
    /// statement or command, then sorted by the order asked for and cut, ties by key, so the cut keeps the true top.
    /// </summary>
    /// <param name="block">The server's block.</param>
    /// <param name="periodStart">The start of the period.</param>
    /// <param name="periodEnd">The end of the period.</param>
    /// <param name="waitTypes">Only these wait types; every type when null.</param>
    /// <param name="maxSamples">The most waiting session reads.</param>
    /// <param name="order">The order before the cut.</param>
    /// <param name="queryHashes">Only the statements and commands of these keys; every one when null.</param>
    /// <param name="limit">The most statements.</param>
    /// <returns>The command; the caller disposes it.</returns>
    internal NpgsqlCommand CreateCommand(
        string block,
        DateTimeOffset periodStart,
        DateTimeOffset periodEnd,
        IReadOnlyCollection<string>? waitTypes,
        int maxSamples,
        WaitedOrder order,
        IReadOnlyCollection<string>? queryHashes,
        int limit)
    {
        ArgumentNullException.ThrowIfNull(order);

        // The column comes from a closed list, never from the request's text.
        var column = order.Column switch
        {
            WaitedColumn.Waited => "waited_ms",
            WaitedColumn.Longest => "longest_ms",
            WaitedColumn.Sessions => "sessions",
            WaitedColumn.Plans => "plan_count",
            _ => throw new ArgumentOutOfRangeException(nameof(order), order.Column, "Not a column of the waits."),
        };
        var direction = order.Descending ? "DESC" : "ASC";
        var command = dataSource.CreateCommand(
            $"""
            WITH {_waitedReads},
            blockers AS (
                SELECT w.statement_key, b.session_id, b.program, b.host, b.query_hash AS blocker_hash,
                       b.text AS blocker_text, count(*)::int AS seen
                FROM waited w
                JOIN storage.{ActivityTables.Sessions} b
                  ON b.block_name = $1 AND b.sampled_at = w.sampled_at AND b.session_id = w.blocked_by
                 AND b.sampled_at >= $2 AND b.sampled_at < $3
                WHERE w.blocked_by > 0
                GROUP BY 1, 2, 3, 4, 5, 6),
            blocker AS (
                SELECT DISTINCT ON (statement_key) *
                FROM blockers
                ORDER BY statement_key, seen DESC, session_id),
            statements AS (
                SELECT statement_key, max(query_hash) AS query_hash,
                       CASE WHEN max(query_hash) = '' THEN max(command) ELSE '' END AS command,
                       mode() WITHIN GROUP (ORDER BY program) AS program, max(database_name) AS database_name, max(text) AS text, count(*)::int AS samples,
                       count(DISTINCT session_id)::int AS sessions, sum(counted_ms)::bigint AS waited_ms,
                       max(wait_ms) AS longest_ms, array_agg(DISTINCT plan_hash) AS plans,
                       cardinality(array_remove(array_agg(DISTINCT plan_hash), ''))::int AS plan_count,
                       array_agg(DISTINCT wait_type) AS types
                FROM waited
                WHERE $8::text[] IS NULL OR statement_key = ANY($8)
                GROUP BY statement_key
                ORDER BY {column} {direction}, statement_key
                LIMIT $7)
            SELECT (SELECT count(*)::int FROM waited), s.query_hash, s.database_name, s.text, s.samples, s.sessions,
                   s.waited_ms, s.longest_ms, s.plans, s.types, b.session_id, b.program, b.host, b.blocker_hash,
                   b.blocker_text, b.seen, s.command, s.program
            FROM (SELECT 1) AS one
            LEFT JOIN statements s ON true
            LEFT JOIN blocker b ON b.statement_key = s.statement_key
            ORDER BY s.{column} {direction} NULLS LAST, s.statement_key
            """);
        AddReadParameters(command, block, periodStart, periodEnd, waitTypes, maxSamples);
        command.Parameters.AddWithValue(limit);
        command.Parameters.Add(new NpgsqlParameter
        {
            NpgsqlDbType = NpgsqlDbType.Array | NpgsqlDbType.Text,
            Value = queryHashes is null ? DBNull.Value : queryHashes.ToArray(),
        });

        return command;
    }

    /// <summary>Adds the parameters of <see cref="_waitedReads"/>, <c>$1</c> to <c>$6</c>.</summary>
    private static void AddReadParameters(
        NpgsqlCommand command,
        string block,
        DateTimeOffset periodStart,
        DateTimeOffset periodEnd,
        IReadOnlyCollection<string>? waitTypes,
        int maxSamples)
    {
        command.Parameters.AddWithValue(block);
        command.Parameters.AddWithValue(periodStart);
        command.Parameters.AddWithValue(periodEnd);
        command.Parameters.Add(new NpgsqlParameter
        {
            NpgsqlDbType = NpgsqlDbType.Array | NpgsqlDbType.Text,
            Value = waitTypes is null ? DBNull.Value : waitTypes.ToArray(),
        });
        command.Parameters.AddWithValue((long)ReadEvery.TotalMilliseconds);
        command.Parameters.AddWithValue(maxSamples);
    }
}
