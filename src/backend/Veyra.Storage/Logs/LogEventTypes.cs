using System.Globalization;
using System.Text;
using Npgsql;
using NpgsqlTypes;
using Veyra.Core.LogQueries;
using Veyra.Core.Telemetry;
using Veyra.Storage.Schema;

namespace Veyra.Storage.Logs;

/// <summary>
/// Event types (ADR 0060, section 6): writes each batch's templates once, with when they were first and last seen,
/// and lists the types of a range from the counts by type the log writer keeps (section 8), never from the lines.
/// </summary>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
internal sealed class LogEventTypes(NpgsqlDataSource dataSource) : ILogEventTypes
{
    private const string _upsert =
        """
        INSERT INTO storage.log_event_type AS kept (event_type, template, first_seen, last_seen)
        SELECT * FROM unnest($1::bigint[], $2::text[], $3::timestamptz[], $4::timestamptz[]) ORDER BY 1
        ON CONFLICT (event_type) DO UPDATE
            SET first_seen = least(kept.first_seen, excluded.first_seen),
                last_seen = greatest(kept.last_seen, excluded.last_seen)
            WHERE excluded.first_seen < kept.first_seen OR excluded.last_seen > kept.last_seen
        """;

    private const string _epoch = "timestamptz '1970-01-01 00:00:00+00'";

    private static readonly TimeSpan _hour = TimeSpan.FromHours(1);

    /// <summary>
    /// Adds a batch's templates in the batch's transaction: one row per distinct type, which a batch has few of, in
    /// the order of their types so two writers never deadlock.
    /// </summary>
    /// <param name="connection">The batch's connection, in its transaction.</param>
    /// <param name="records">The batch.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>A task that completes when the templates are written.</returns>
    public static async Task AddAsync(
        NpgsqlConnection connection,
        IReadOnlyList<LogRecord> records,
        CancellationToken cancellationToken)
    {
        var seen = new Dictionary<long, (string Text, DateTimeOffset First, DateTimeOffset Last)>();

        foreach (var record in records)
        {
            if (record.Template is not { } template)
            {
                continue;
            }

            seen[template.Type] = seen.TryGetValue(template.Type, out var known)
                ? (known.Text, Min(known.First, record.Timestamp), Max(known.Last, record.Timestamp))
                : (template.Text, record.Timestamp, record.Timestamp);
        }

        if (seen.Count == 0)
        {
            return;
        }

        await using var command = new NpgsqlCommand(_upsert, connection);
        command.Parameters.AddWithValue(seen.Keys.ToArray());
        command.Parameters.AddWithValue(seen.Values.Select(row => row.Text).ToArray());
        command.Parameters.AddWithValue(NpgsqlDbType.Array | NpgsqlDbType.TimestampTz, ToArray(seen, row => row.First));
        command.Parameters.AddWithValue(NpgsqlDbType.Array | NpgsqlDbType.TimestampTz, ToArray(seen, row => row.Last));
        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    /// <inheritdoc />
    public async Task<LogEventTypeList?> ListAsync(LogEventTypeRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        var query = request.Query;

        if (!LogCounts.IsCountable(query))
        {
            return null;
        }

        // The counts by type are kept per hour, so the range is read in whole hours.
        var from = TimeBins.Floor(query.From, _hour);
        var to = TimeBins.Ceiling(query.To, _hour);
        var size = request.BucketSize < _hour ? _hour : request.BucketSize;
        var starts = LogCountPlan.BucketStarts(from, to, size);

        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var command = CreateListCommand(query, from, to, size, request.Newest, request.Limit);
        command.Connection = connection;

        var items = new List<LogEventTypeCount>();
        var more = false;
        var place = starts
            .Select((start, index) => (start, index))
            .ToDictionary(pair => pair.start, pair => pair.index);

        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                if (items.Count == request.Limit)
                {
                    more = true;

                    break;
                }

                var buckets = new long[starts.Count];
                var bucketStarts = reader.GetFieldValue<DateTimeOffset[]>(5);
                var bucketRecords = reader.GetFieldValue<long[]>(6);

                for (var index = 0; index < bucketStarts.Length; index++)
                {
                    if (place.TryGetValue(bucketStarts[index], out var at))
                    {
                        buckets[at] += bucketRecords[index];
                    }
                }

                items.Add(new LogEventTypeCount(
                    reader.GetInt64(0),
                    reader.GetString(1),
                    reader.GetFieldValue<DateTimeOffset>(2),
                    reader.GetFieldValue<DateTimeOffset>(3),
                    reader.GetInt64(4),
                    buckets));
            }
        }

        await using var since = new NpgsqlCommand("SELECT min(first_seen) FROM storage.log_event_type", connection);
        var began = await since.ExecuteScalarAsync(cancellationToken);

        // Npgsql reads a timestamptz as a UTC DateTime.
        return new LogEventTypeList(items, more, began is DateTime utc ? new DateTimeOffset(utc) : null, starts);
    }

    /// <summary>
    /// The statement of the list: the hourly counts by type over the range, added up per type and per bucket, joined
    /// to the templates, one more than the limit to tell whether there are more.
    /// </summary>
    /// <param name="query">The range and its filters.</param>
    /// <param name="from">The range's first whole hour.</param>
    /// <param name="to">The end of its last hour.</param>
    /// <param name="size">The width of the trend's buckets.</param>
    /// <param name="newest">First seen newest first, or the most lines first.</param>
    /// <param name="limit">How many types.</param>
    /// <returns>The command, without a connection.</returns>
    internal static NpgsqlCommand CreateListCommand(
        LogQuery query,
        DateTimeOffset from,
        DateTimeOffset to,
        TimeSpan size,
        bool newest,
        int limit)
    {
        var command = new NpgsqlCommand();
        command.Parameters.AddWithValue(size);
        command.Parameters.AddWithValue(from);
        command.Parameters.AddWithValue(to);
        command.Parameters.AddWithValue(LogGroupCounts.TypeDimension);

        var sql = new StringBuilder(
            $"""
            WITH counted AS (
                SELECT value::bigint AS event_type, date_bin($1, hour, {_epoch}) AS bucket,
                       sum(records)::bigint AS records
                FROM storage.log_group_count_hour
                WHERE hour >= $2 AND hour < $3 AND dimension = $4 AND name = '' AND value IS NOT NULL
            """);
        LogGroupStore.AppendServices(sql, command, query);
        LogCounts.AppendCountFilters(sql, command, query);
        command.Parameters.AddWithValue(limit + 1);
        var order = newest ? "t.first_seen DESC, totals.records DESC" : "totals.records DESC, t.first_seen DESC";
        sql.Append(
            CultureInfo.InvariantCulture,
            $"""
                GROUP BY 1, 2
            ),
            totals AS (
                SELECT event_type, sum(records)::bigint AS records, array_agg(bucket) AS buckets,
                       array_agg(records) AS bucket_records
                FROM counted
                GROUP BY 1
            )
            SELECT t.event_type, t.template, t.first_seen, t.last_seen, totals.records, totals.buckets,
                   totals.bucket_records
            FROM totals
            JOIN storage.log_event_type t ON t.event_type = totals.event_type
            ORDER BY {order}, t.event_type
            LIMIT ${command.Parameters.Count}
            """);
        command.CommandText = sql.ToString();

        return command;
    }

    private static DateTimeOffset[] ToArray(
        Dictionary<long, (string Text, DateTimeOffset First, DateTimeOffset Last)> seen,
        Func<(string Text, DateTimeOffset First, DateTimeOffset Last), DateTimeOffset> pick) =>
        seen.Values.Select(pick).ToArray();

    private static DateTimeOffset Min(DateTimeOffset a, DateTimeOffset b) => a < b ? a : b;

    private static DateTimeOffset Max(DateTimeOffset a, DateTimeOffset b) => a > b ? a : b;
}
