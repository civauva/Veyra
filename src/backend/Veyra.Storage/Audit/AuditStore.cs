using System.Globalization;
using System.Text.Json;
using Npgsql;
using NpgsqlTypes;
using Veyra.Core.Audit;

namespace Veyra.Storage.Audit;

/// <summary>
/// The audit trail in PostgreSQL (VEY-100, ADR 0041): records are chained and inserted under a lock on the chain's
/// row, read with their filters on the server, checked from the chain's start, and dropped a month at a time.
/// </summary>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
/// <param name="clock">The time a record is chained, and the month partitions are made for.</param>
internal sealed class AuditStore(NpgsqlDataSource dataSource, TimeProvider clock) : IAuditWriter, IAuditTrail
{
    /// <summary>The fewest days a record is kept, whatever the setting says.</summary>
    public const int MinimumRetentionDays = 90;

    /// <summary>
    /// How far ahead of Veyra's clock a record's own time may be, for senders whose clock runs a little fast.
    /// </summary>
    public static readonly TimeSpan AllowedSkew = TimeSpan.FromMinutes(5);

    /// <summary>The attribute that keeps the time a record claimed when it was further ahead than that.</summary>
    public const string ClaimedTimeAttribute = "audit.claimed_time";

    // PostgreSQL's error code for a violated check, raised when the default partition already holds rows for a month.
    private const string _checkViolation = "23514";

    private const string _columns =
        "sequence, chained_at, time, service_name, environment, action, actor, target, outcome, body, trace_id, "
        + "span_id, attributes, resource_attributes, previous_hash, hash";

    private const string _insert =
        $"INSERT INTO storage.audit_record ({_columns}) "
        + "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)";

    /// <inheritdoc />
    public async Task WriteAsync(IReadOnlyList<AuditRecord> records, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(records);

        if (records.Count == 0)
        {
            return;
        }

        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        // The row lock makes writers take turns, so every record gets the next number and the hash before it.
        long sequence;
        string hash;

        await using (var head = new NpgsqlCommand(
            "SELECT head_sequence, head_hash FROM storage.audit_chain WHERE id = 1 FOR UPDATE",
            connection,
            transaction))
        await using (var reader = await head.ExecuteReaderAsync(cancellationToken))
        {
            await reader.ReadAsync(cancellationToken);
            sequence = reader.GetInt64(0);
            hash = reader.GetString(1);
        }

        var chainedAt = AuditChain.ToMicroseconds(clock.GetUtcNow());
        await using var batch = new NpgsqlBatch(connection, transaction);

        foreach (var sent in records)
        {
            var record = Clamp(sent, chainedAt);
            var previous = hash;
            sequence++;
            hash = AuditChain.Hash(previous, sequence, chainedAt, record);
            batch.BatchCommands.Add(Insert(sequence, chainedAt, record, previous, hash));
        }

        var advance = new NpgsqlBatchCommand(
            "UPDATE storage.audit_chain SET head_sequence = $1, head_hash = $2 WHERE id = 1");
        advance.Parameters.Add(new NpgsqlParameter { Value = sequence });
        advance.Parameters.Add(new NpgsqlParameter { Value = hash });
        batch.BatchCommands.Add(advance);

        await batch.ExecuteNonQueryAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<ChainedAuditRecord>> ListAsync(
        AuditQuery query,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(query);

        var action = query.Action is { Length: > 0 } named && named.EndsWith('*')
            ? (Value: Like(named[..^1]) + "%", Prefix: true)
            : (Value: query.Action, Prefix: false);

        await using var command = dataSource.CreateCommand(
            $"""
            SELECT {_columns} FROM storage.audit_record
            WHERE time >= $1 AND time < $2
              AND ($3::text IS NULL OR actor = $3)
              AND ($4::text IS NULL OR (CASE WHEN $5 THEN action LIKE $4 ELSE action = $4 END))
              AND ($6::text IS NULL OR target ILIKE '%' || $6 || '%')
              AND ($7::text IS NULL OR service_name = $7)
              AND ($8::bigint IS NULL OR (time, sequence) < (
                  SELECT time, sequence FROM storage.audit_record WHERE sequence = $8 LIMIT 1))
            ORDER BY time DESC, sequence DESC
            LIMIT $9
            """);
        command.Parameters.Add(new NpgsqlParameter { Value = query.From });
        command.Parameters.Add(new NpgsqlParameter { Value = query.To });
        command.Parameters.Add(Text(Blank(query.Actor)));
        command.Parameters.Add(Text(Blank(action.Value)));
        command.Parameters.Add(new NpgsqlParameter { Value = action.Prefix });
        command.Parameters.Add(Text(Blank(query.Target) is { } target ? Like(target) : null));
        command.Parameters.Add(Text(Blank(query.Service)));
        command.Parameters.Add(Number(query.Before));
        command.Parameters.Add(new NpgsqlParameter { Value = query.Limit });

        return await ReadAllAsync(command, cancellationToken);
    }

    /// <inheritdoc />
    public async Task<ChainedAuditRecord?> GetAsync(long sequence, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            $"SELECT {_columns} FROM storage.audit_record WHERE sequence = $1 LIMIT 1");
        command.Parameters.Add(new NpgsqlParameter { Value = sequence });

        return (await ReadAllAsync(command, cancellationToken)).FirstOrDefault();
    }

    /// <inheritdoc />
    public async Task<AuditCheck> CheckAsync(CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(
            System.Data.IsolationLevel.RepeatableRead,
            cancellationToken);

        long expected;
        string previous;

        await using (var start = new NpgsqlCommand(
            "SELECT start_sequence, start_hash FROM storage.audit_chain WHERE id = 1",
            connection,
            transaction))
        await using (var reader = await start.ExecuteReaderAsync(cancellationToken))
        {
            await reader.ReadAsync(cancellationToken);
            expected = reader.GetInt64(0) + 1;
            previous = reader.GetString(1);
        }

        long records = 0;
        long? firstBad = null;
        long? last = null;
        string? lastHash = null;

        await using (var read = new NpgsqlCommand(
            $"SELECT {_columns} FROM storage.audit_record WHERE sequence >= $1 ORDER BY sequence",
            connection,
            transaction))
        {
            read.Parameters.Add(new NpgsqlParameter { Value = expected });
            await using var reader = await read.ExecuteReaderAsync(cancellationToken);

            while (await reader.ReadAsync(cancellationToken))
            {
                var record = Read(reader);
                var computed = AuditChain.Hash(previous, record.Sequence, record.ChainedAt, record.Record);
                var fits = record.Sequence == expected && record.PreviousHash == previous && record.Hash == computed;

                if (!fits && firstBad is null)
                {
                    firstBad = record.Sequence;
                }

                records++;
                expected = record.Sequence + 1;
                previous = record.Hash;
                last = record.Sequence;
                lastHash = record.Hash;
            }
        }

        // The records' own links cannot show that the newest ones were removed: the chain's head, which every write
        // advances, still names the last record written, so a shorter tail is caught here (VEY-247).
        await using (var head = new NpgsqlCommand(
            "SELECT head_sequence, head_hash FROM storage.audit_chain WHERE id = 1",
            connection,
            transaction))
        await using (var reader = await head.ExecuteReaderAsync(cancellationToken))
        {
            await reader.ReadAsync(cancellationToken);
            var headSequence = reader.GetInt64(0);
            var headHash = reader.GetString(1);

            if (firstBad is null && (expected - 1 != headSequence || previous != headHash))
            {
                firstBad = expected;
            }
        }

        var check = new AuditCheck(
            AuditChain.ToMicroseconds(clock.GetUtcNow()),
            records,
            firstBad is null,
            firstBad,
            last,
            lastHash);

        await using (var keep = new NpgsqlCommand(
            """
            INSERT INTO storage.audit_check (at, records, intact, first_bad, last_sequence, last_hash)
            VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (at) DO NOTHING
            """,
            connection,
            transaction))
        {
            keep.Parameters.Add(new NpgsqlParameter { Value = check.At });
            keep.Parameters.Add(new NpgsqlParameter { Value = check.Records });
            keep.Parameters.Add(new NpgsqlParameter { Value = check.Intact });
            keep.Parameters.Add(Number(check.FirstBad));
            keep.Parameters.Add(Number(check.LastSequence));
            keep.Parameters.Add(Text(check.LastHash));
            await keep.ExecuteNonQueryAsync(cancellationToken);
        }

        await transaction.CommitAsync(cancellationToken);

        return check;
    }

    /// <inheritdoc />
    public async Task<AuditCheck?> LatestCheckAsync(CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            SELECT at, records, intact, first_bad, last_sequence, last_hash
            FROM storage.audit_check ORDER BY at DESC LIMIT 1
            """);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        if (!await reader.ReadAsync(cancellationToken))
        {
            return null;
        }

        return new AuditCheck(
            reader.GetFieldValue<DateTimeOffset>(0),
            reader.GetInt64(1),
            reader.GetBoolean(2),
            reader.IsDBNull(3) ? null : reader.GetInt64(3),
            reader.IsDBNull(4) ? null : reader.GetInt64(4),
            reader.IsDBNull(5) ? null : reader.GetString(5));
    }

    /// <summary>Creates the partitions of this month and the next, if they do not exist.</summary>
    /// <remarks>
    /// PostgreSQL refuses a month's partition while the default partition holds rows of that month, which only a clock
    /// that jumped ahead leaves there. The month then stays in the default partition, as logs do, and the caller is
    /// told; refusing would stop every later maintenance and the day's check of the chain (VEY-247).
    /// </remarks>
    /// <param name="cancellationToken">Cancels the work.</param>
    /// <returns>The months that stay in the default partition; empty when both exist.</returns>
    public async Task<IReadOnlyList<DateOnly>> EnsurePartitionsAsync(CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow().UtcDateTime;
        var month = new DateOnly(now.Year, now.Month, 1);
        var stayed = new List<DateOnly>();

        foreach (var start in new[] { month, month.AddMonths(1) })
        {
            // Partition bounds cannot be parameters, so the SQL is built from a date this method formatted itself.
            await using var command = dataSource.CreateCommand(
                $"""
                CREATE TABLE IF NOT EXISTS storage.{Name(start)}
                    PARTITION OF storage.audit_record
                    FOR VALUES FROM ('{Day(start)} 00:00:00+00') TO ('{Day(start.AddMonths(1))} 00:00:00+00')
                """);

            try
            {
                await command.ExecuteNonQueryAsync(cancellationToken);
            }
            catch (PostgresException exception) when (exception.SqlState == _checkViolation)
            {
                stayed.Add(start);
            }
        }

        return stayed;
    }

    /// <summary>
    /// Drops the months that ended more than the retention ago, oldest first. Before each, its last record becomes the
    /// chain's start, so the records after it stay checkable.
    /// </summary>
    /// <param name="retentionDays">How long records are kept; never less than <see cref="MinimumRetentionDays"/>.</param>
    /// <param name="cancellationToken">Cancels the work.</param>
    /// <returns>How many months were dropped.</returns>
    public async Task<int> ApplyRetentionAsync(int retentionDays, CancellationToken cancellationToken)
    {
        var cutoff = clock.GetUtcNow().AddDays(-Math.Max(retentionDays, MinimumRetentionDays));
        var dropped = 0;

        foreach (var month in await MonthsAsync(cancellationToken))
        {
            var end = new DateTimeOffset(month.AddMonths(1).ToDateTime(TimeOnly.MinValue), TimeSpan.Zero);

            if (end > cutoff)
            {
                break;
            }

            await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
            await using var transaction = await connection.BeginTransactionAsync(cancellationToken);
            await using (var anchor = new NpgsqlCommand(
                $"""
                UPDATE storage.audit_chain SET start_sequence = last.sequence, start_hash = last.hash
                FROM (SELECT sequence, hash FROM storage.{Name(month)} ORDER BY sequence DESC LIMIT 1) AS last
                WHERE id = 1 AND last.sequence > start_sequence
                """,
                connection,
                transaction))
            {
                await anchor.ExecuteNonQueryAsync(cancellationToken);
            }

            await using (var drop = new NpgsqlCommand($"DROP TABLE storage.{Name(month)}", connection, transaction))
            {
                await drop.ExecuteNonQueryAsync(cancellationToken);
            }

            await transaction.CommitAsync(cancellationToken);
            dropped++;
        }

        return dropped;
    }

    /// <summary>The retention the last maintenance applied, to tell a change of it.</summary>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The days, or <see langword="null"/> before the first.</returns>
    public async Task<int?> AppliedRetentionAsync(CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            "SELECT retention_days FROM storage.audit_chain WHERE id = 1");
        var value = await command.ExecuteScalarAsync(cancellationToken);

        return value is int days ? days : null;
    }

    /// <summary>Keeps the retention maintenance applied.</summary>
    /// <param name="days">The days.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>A task that completes when it is kept.</returns>
    public async Task KeepRetentionAsync(int days, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            "UPDATE storage.audit_chain SET retention_days = $1 WHERE id = 1");
        command.Parameters.Add(new NpgsqlParameter { Value = days });
        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    private async Task<List<DateOnly>> MonthsAsync(CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            SELECT child.relname FROM pg_inherits
            JOIN pg_class parent ON parent.oid = pg_inherits.inhparent
            JOIN pg_class child ON child.oid = pg_inherits.inhrelid
            JOIN pg_namespace ns ON ns.oid = parent.relnamespace
            WHERE ns.nspname = 'storage' AND parent.relname = 'audit_record' AND child.relname ~ '^audit_record_\d{6}$'
            """);
        var months = new List<DateOnly>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        while (await reader.ReadAsync(cancellationToken))
        {
            var month = reader.GetString(0)["audit_record_".Length..];
            months.Add(DateOnly.ParseExact($"{month}01", "yyyyMMdd", CultureInfo.InvariantCulture));
        }

        return [.. months.Order()];
    }

    /// <summary>
    /// Keeps a record's time no later than shortly after it arrived. A sender's wrong clock, or a forged record, would
    /// otherwise sit on top of the newest-first screen for years. The time it claimed is kept beside it.
    /// </summary>
    private static AuditRecord Clamp(AuditRecord record, DateTimeOffset arrived)
    {
        if (record.Time <= arrived + AllowedSkew)
        {
            return record;
        }

        var attributes = new Dictionary<string, string>(record.Attributes, StringComparer.Ordinal)
        {
            [ClaimedTimeAttribute] = record.Time.ToString("O", CultureInfo.InvariantCulture),
        };

        return record with { Time = arrived, Attributes = attributes };
    }

    private static string Name(DateOnly month) =>
        $"audit_record_{month.ToString("yyyyMM", CultureInfo.InvariantCulture)}";

    private static string Day(DateOnly day) => day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    private static NpgsqlBatchCommand Insert(
        long sequence,
        DateTimeOffset chainedAt,
        AuditRecord record,
        string previous,
        string hash)
    {
        var command = new NpgsqlBatchCommand(_insert);
        command.Parameters.Add(new NpgsqlParameter { Value = sequence });
        command.Parameters.Add(new NpgsqlParameter { Value = chainedAt });
        command.Parameters.Add(new NpgsqlParameter { Value = AuditChain.ToMicroseconds(record.Time) });
        command.Parameters.Add(new NpgsqlParameter { Value = record.ServiceName });
        command.Parameters.Add(Text(record.Environment));
        command.Parameters.Add(new NpgsqlParameter { Value = record.Action });
        command.Parameters.Add(Text(record.Actor));
        command.Parameters.Add(Text(record.Target));
        command.Parameters.Add(Text(record.Outcome));
        command.Parameters.Add(new NpgsqlParameter { Value = record.Body });
        command.Parameters.Add(Text(record.TraceId));
        command.Parameters.Add(Text(record.SpanId));
        command.Parameters.Add(Json(record.Attributes));
        command.Parameters.Add(Json(record.ResourceAttributes));
        command.Parameters.Add(new NpgsqlParameter { Value = previous });
        command.Parameters.Add(new NpgsqlParameter { Value = hash });

        return command;
    }

    private static async Task<List<ChainedAuditRecord>> ReadAllAsync(
        NpgsqlCommand command,
        CancellationToken cancellationToken)
    {
        var records = new List<ChainedAuditRecord>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        while (await reader.ReadAsync(cancellationToken))
        {
            records.Add(Read(reader));
        }

        return records;
    }

    private static ChainedAuditRecord Read(NpgsqlDataReader reader) => new(
        reader.GetInt64(0),
        reader.GetFieldValue<DateTimeOffset>(1),
        new AuditRecord(
            reader.GetFieldValue<DateTimeOffset>(2),
            reader.GetString(3),
            Optional(reader, 4),
            reader.GetString(5),
            Optional(reader, 6),
            Optional(reader, 7),
            Optional(reader, 8),
            reader.GetString(9),
            Optional(reader, 10),
            Optional(reader, 11),
            Map(reader.GetString(12)),
            Map(reader.GetString(13))),
        reader.GetString(14),
        reader.GetString(15));

    private static string? Optional(NpgsqlDataReader reader, int ordinal) =>
        reader.IsDBNull(ordinal) ? null : reader.GetString(ordinal);

    private static Dictionary<string, string> Map(string json) =>
        JsonSerializer.Deserialize<Dictionary<string, string>>(json) ?? [];

    private static NpgsqlParameter Json(IReadOnlyDictionary<string, string> values) => new()
    {
        Value = JsonSerializer.Serialize(values),
        NpgsqlDbType = NpgsqlDbType.Jsonb,
    };

    private static NpgsqlParameter<long?> Number(long? value) =>
        new() { TypedValue = value, NpgsqlDbType = NpgsqlDbType.Bigint };

    private static NpgsqlParameter<string?> Text(string? value) =>
        new() { TypedValue = value, NpgsqlDbType = NpgsqlDbType.Text };

    private static string? Blank(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    // LIKE's own characters in a value are matched as themselves.
    private static string Like(string value) =>
        value.Replace("\\", "\\\\", StringComparison.Ordinal)
            .Replace("%", "\\%", StringComparison.Ordinal)
            .Replace("_", "\\_", StringComparison.Ordinal);
}
