using System.Globalization;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Options;
using Npgsql;
using NpgsqlTypes;
using Veyra.Core.Security;
using Veyra.Core.Telemetry;
using Veyra.Core.Traces;
using Veyra.Storage.Ingest;
using Veyra.Storage.Jobs;

namespace Veyra.Storage.Traces;

/// <summary>
/// Writes spans to <c>storage.span</c> and reads them back as traces and as the trace list (ADR 0014).
/// </summary>
/// <remarks>
/// Every read is bounded in time, so PostgreSQL reads only the daily partitions it needs. The list is read from the
/// root-span indexes alone and pages by start time and span ID; what the other spans of a listed trace add (their
/// count, failures, and services) is counted for that page's traces only.
/// </remarks>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
/// <param name="options">The Storage settings, with the attributes that name a job (ADR 0027).</param>
internal sealed class SpanStore(NpgsqlDataSource dataSource, IOptionsMonitor<StorageOptions> options)
    : ISpanWriter, ITraceSearch, IClickTraceSearch
{
    /// <summary>The partitioned table.</summary>
    public const string Table = "span";

    /// <summary>
    /// The most traces the duration chart, its figures, and the slowest services read, whatever the window holds: all
    /// of a quieter window, and of a busier one as many spread over the whole of it.
    /// </summary>
    public const int MaxDurationsRead = 20_000;

    // The slots a busy window is read in: one per few pixels of the widest chart.
    private const int _spreadSlots = 200;

    /// <summary>How many traces the chart reads; <see cref="MaxDurationsRead"/>, smaller only in tests.</summary>
    internal int DurationsRead { get; init; } = MaxDurationsRead;

    // Spans of one trace can start before the root on a sender with a slower clock, or long after it in a job; this
    // much on either side of the page's roots finds them and still keeps the read to a day or two.
    private static readonly TimeSpan _traceMargin = TimeSpan.FromMinutes(30);

    private const string _copyCommand =
        """
        COPY storage.span
            (trace_id, span_id, parent_span_id, name, kind, start_time, duration_us, status, status_message,
             service_name, environment, host_name, attributes, resource_attributes, events, links,
             dropped_attributes, dropped_events, dropped_links)
        FROM STDIN (FORMAT BINARY)
        """;

    private const string _spanColumns =
        "trace_id, span_id, parent_span_id, name, kind, start_time, duration_us, status, status_message, service_name, "
        + "environment, host_name, attributes::text, resource_attributes::text, events::text, links::text, "
        + "dropped_attributes, dropped_events, dropped_links";

    // The columns of a row of the list, in the order ListAsync reads them; every root-span index holds them.
    private const string _listColumns =
        "trace_id, span_id, name, service_name, environment, start_time, duration_us, status";

    // Per trace and service: how many spans and how many failed.
    private const string _servicesOfTraces =
        """
        SELECT trace_id, service_name, count(*)::int, count(*) FILTER (WHERE status = 2)::int
        FROM storage.span
        WHERE trace_id = ANY($1) AND start_time >= $2 AND start_time < $3
        GROUP BY trace_id, service_name
        """;

    // The failed spans of the page's traces, at most 50 a trace, with the message of their first exception.
    private const string _failuresOfTraces =
        """
        SELECT trace_id, span_id, parent_span_id, service_name, name, status_message, message, statement, summary,
               system
        FROM (
            SELECT trace_id, span_id, parent_span_id, service_name, name, status_message, start_time,
                   coalesce(attributes ->> 'db.query.text', attributes ->> 'db.statement') AS statement,
                   attributes ->> 'db.query.summary' AS summary,
                   coalesce(attributes ->> 'db.system.name', attributes ->> 'db.system') AS system,
                   (SELECT event -> 'attributes' ->> 'exception.message'
                    FROM jsonb_array_elements(events) AS event
                    WHERE event ->> 'name' = 'exception'
                    LIMIT 1) AS message,
                   row_number() OVER (PARTITION BY trace_id ORDER BY start_time) AS position
            FROM storage.span
            WHERE trace_id = ANY($1) AND start_time >= $2 AND start_time < $3 AND status = 2) AS failed
        WHERE position <= 50
        ORDER BY trace_id, start_time
        """;

    /// <summary>
    /// Stores a batch with binary <c>COPY</c>, the fastest way to insert many rows, and adds it to the ingest counts
    /// (ADR 0023) and its job runs (ADR 0027) in the same transaction, so neither ever disagrees with the spans.
    /// </summary>
    /// <param name="spans">The spans to store.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>A task that completes when the batch is stored.</returns>
    public async Task WriteAsync(IReadOnlyList<Span> spans, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(spans);

        if (spans.Count == 0)
        {
            return;
        }

        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);
        await using var writer = await connection.BeginBinaryImportAsync(_copyCommand, cancellationToken);

        foreach (var span in spans)
        {
            await writer.StartRowAsync(cancellationToken);
            await writer.WriteAsync(Convert.FromHexString(span.TraceId), NpgsqlDbType.Bytea, cancellationToken);
            await writer.WriteAsync(Convert.FromHexString(span.SpanId), NpgsqlDbType.Bytea, cancellationToken);

            if (span.ParentSpanId is null)
            {
                await writer.WriteNullAsync(cancellationToken);
            }
            else
            {
                await writer.WriteAsync(
                    Convert.FromHexString(span.ParentSpanId),
                    NpgsqlDbType.Bytea,
                    cancellationToken);
            }

            await writer.WriteAsync(span.Name, NpgsqlDbType.Text, cancellationToken);
            await writer.WriteAsync((short)span.Kind, NpgsqlDbType.Smallint, cancellationToken);
            await writer.WriteAsync(span.Start, NpgsqlDbType.TimestampTz, cancellationToken);
            await writer.WriteAsync((long)span.Duration.TotalMicroseconds, NpgsqlDbType.Bigint, cancellationToken);
            await writer.WriteAsync((short)span.Status, NpgsqlDbType.Smallint, cancellationToken);
            await WriteNullableAsync(writer, span.StatusMessage, cancellationToken);
            await writer.WriteAsync(span.ServiceName, NpgsqlDbType.Text, cancellationToken);
            await WriteNullableAsync(writer, span.Environment, cancellationToken);
            await WriteNullableAsync(writer, span.HostName, cancellationToken);
            await writer.WriteAsync(JsonSerializer.Serialize(span.Attributes), NpgsqlDbType.Jsonb, cancellationToken);
            await writer.WriteAsync(
                JsonSerializer.Serialize(span.ResourceAttributes),
                NpgsqlDbType.Jsonb,
                cancellationToken);
            await writer.WriteAsync(
                JsonSerializer.Serialize(span.Events.Select(@event => new
                {
                    time = @event.Timestamp,
                    name = @event.Name,
                    attributes = @event.Attributes,
                })),
                NpgsqlDbType.Jsonb,
                cancellationToken);
            await writer.WriteAsync(
                JsonSerializer.Serialize(span.Links.Select(link => new
                {
                    traceId = link.TraceId,
                    spanId = link.SpanId,
                    attributes = link.Attributes,
                })),
                NpgsqlDbType.Jsonb,
                cancellationToken);
            await writer.WriteAsync(span.Dropped.Attributes, NpgsqlDbType.Integer, cancellationToken);
            await writer.WriteAsync(span.Dropped.Events, NpgsqlDbType.Integer, cancellationToken);
            await writer.WriteAsync(span.Dropped.Links, NpgsqlDbType.Integer, cancellationToken);
        }

        await writer.CompleteAsync(cancellationToken);
        await writer.CloseAsync(cancellationToken);

        // After the copy, so a run's steps among this batch's own spans are found with those stored before.
        await JobRuns.AddTracedAsync(
            connection,
            spans,
            options.CurrentValue.Jobs.NameAttributeList(),
            cancellationToken);
        await IngestCounts.AddAsync(
            connection,
            IngestSignal.Spans,
            spans.Select(span => (span.Start, span.Environment)),
            cancellationToken);

        // Who calls whom, per minute, for the topology (ADR 0043), exact as the batch is.
        await Calls.CallCounts.AddAsync(connection, spans, cancellationToken);

        // How many spans each trace has, for the list by span count (ADR 0057).
        await TraceSpans.AddAsync(connection, spans, cancellationToken);
        await transaction.CommitAsync(cancellationToken);
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<Span>> GetTraceAsync(
        string traceId,
        DateTimeOffset? around,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(traceId);

        var id = Convert.FromHexString(traceId);

        if (around is { } time)
        {
            // Its day and the days next to it: a trace that started just before midnight, or a long job.
            var day = new DateTimeOffset(time.UtcDateTime.Date, TimeSpan.Zero);
            var spans = await ReadTraceAsync(id, day.AddDays(-1), day.AddDays(2), cancellationToken);

            if (spans.Count > 0)
            {
                return spans;
            }
        }

        return await ReadTraceAsync(id, null, null, cancellationToken);
    }

    /// <summary>
    /// How many of the newest traces of a window a read by span count orders or filters (ADR 0057); smaller in tests.
    /// </summary>
    internal int NewestLimit { get; init; } = TraceQuery.NewestRead;

    /// <inheritdoc />
    public async Task<TracePage> ListAsync(TraceQuery query, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(query);

        var newest = query.ReadsNewest;
        var roots = new List<TraceSummary>();
        var counted = new List<int>();
        var read = 0;

        // The connection goes back to the pool once the roots are read, before the page's other spans are counted.
        await using (var connection = await OpenRootsAsync(query, cancellationToken))
        await using (var built = CreateRootsCommand(
            query,
            newest ? _listColumns + ", spans, newest_read" : _listColumns,
            query.Limit + 1,
            paged: true))
        await using (var command = On(connection, built))
        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                roots.Add(new TraceSummary(
                    Hex(reader, 0),
                    Hex(reader, 1),
                    reader.GetString(2),
                    reader.GetString(3),
                    reader.IsDBNull(4) ? null : reader.GetString(4),
                    reader.GetFieldValue<DateTimeOffset>(5),
                    TimeSpan.FromMicroseconds(reader.GetInt64(6)),
                    reader.GetInt16(7) == (short)SpanStatus.Error,
                    0,
                    0,
                    null,
                    []));

                if (newest)
                {
                    counted.Add(reader.GetInt32(8));
                    read = reader.GetInt32(9);
                }
            }
        }

        // Said only when the window held more traces than were read, so the list was chosen among the newest.
        int? newestRead = newest && read >= NewestLimit ? read : null;

        if (roots.Count <= query.Limit)
        {
            return new TracePage(await CountOthersAsync(roots, cancellationToken), null, newestRead);
        }

        roots.RemoveRange(query.Limit, roots.Count - query.Limit);
        var last = roots[^1];
        var sort = query.Order;
        var next = new TraceListCursor(
            sort,
            last.Start,
            last.TraceId,
            last.RootSpanId,
            last.Duration,
            last.Failed,
            sort.Key switch
            {
                TraceSortKey.Name => last.Name,
                TraceSortKey.Service => last.ServiceName,
                _ => null,
            },
            sort.Key == TraceSortKey.Spans ? counted[query.Limit - 1] : 0);

        return new TracePage(await CountOthersAsync(roots, cancellationToken), next, newestRead);
    }

    /// <inheritdoc />
    public async Task<TraceDurations> DurationsAsync(
        TraceQuery query,
        int maxPoints,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(query);

        await using var connection = await OpenRootsAsync(query, cancellationToken);
        await using var built = CreateSpreadRootsCommand(query, "trace_id, start_time, duration_us, status");
        await using var command = On(connection, built);
        var read = new List<TraceDurationPoint>();

        await using (var reader = await command.ExecuteReaderAsync(cancellationToken))
        {
            while (await reader.ReadAsync(cancellationToken))
            {
                read.Add(new TraceDurationPoint(
                    Hex(reader, 0),
                    reader.GetFieldValue<DateTimeOffset>(1),
                    TimeSpan.FromMicroseconds(reader.GetInt64(2)),
                    reader.GetInt16(3) == (short)SpanStatus.Error));
            }
        }

        if (read.Count == 0)
        {
            return new TraceDurations([], 0, null);
        }

        // Nearest rank: the duration that 95 of 100 traces did not exceed.
        var sorted = read.Select(point => point.Duration).Order().ToList();
        var p95 = sorted[(int)Math.Ceiling(sorted.Count * 0.95) - 1];

        // Failed and slow traces are what people look for, so all of them are drawn; the rest is an even sample.
        var notable = read.Where(point => point.Failed || point.Duration >= p95).Take(maxPoints).ToList();
        var rest = read.Where(point => !point.Failed && point.Duration < p95).ToList();
        var room = Math.Min(maxPoints - notable.Count, rest.Count);
        var sample = room <= 0
            ? []
            : Enumerable.Range(0, room).Select(i => rest[(int)((long)i * rest.Count / room)]);

        return new TraceDurations(
            notable.Concat(sample).OrderBy(point => point.Start).ToList(),
            read.Count,
            p95,
            read.Count(point => point.Failed),
            read.Count(point => !point.Failed && point.Duration >= p95));
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<TraceServiceCount>> ServicesAsync(
        TraceQuery query,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(query);

        await using var connection = await OpenRootsAsync(query, cancellationToken);
        await using var built = CreateSpreadRootsCommand(
            query with { Services = null },
            "service_name, duration_us, status");

        // Counted from the newest roots the chart reads, so the cost has the same bound however busy the window was.
        // percentile_disc is the nearest rank, as the chart's 95th percentile.
        built.CommandText =
            "SELECT service_name, count(*)::int, count(*) FILTER (WHERE status = 2)::int, "
            + "percentile_disc(0.95) WITHIN GROUP (ORDER BY duration_us) "
            + $"FROM ({built.CommandText}) AS newest GROUP BY 1 ORDER BY 2 DESC, 1";

        await using var command = On(connection, built);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var services = new List<TraceServiceCount>();

        while (await reader.ReadAsync(cancellationToken))
        {
            services.Add(new TraceServiceCount(
                reader.GetString(0),
                reader.GetInt32(1),
                reader.GetInt32(2),
                TimeSpan.FromMicroseconds(reader.GetInt64(3))));
        }

        return services;
    }

    /// <inheritdoc />
    /// <remarks>
    /// The percentiles come from the newest roots the chart reads, so the 95th percentile is the one the list's slow
    /// filter uses. The counts are of every root in the window and in the period before, read from the root-span
    /// indexes alone; the plan tests explain them.
    /// </remarks>
    public async Task<TraceFigures> FiguresAsync(TraceQuery query, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(query);

        await using var connection = await OpenRootsAsync(query, cancellationToken);
        var (p50, p95) = await PercentilesAsync(connection, query, cancellationToken);
        var length = query.To - query.From;
        var hasPrevious = query.From.UtcTicks - DateTimeOffset.MinValue.UtcTicks >= length.Ticks;

        await using var batch = connection.CreateBatch();
        await using var figures = CreateFiguresCommand(query, p95);
        batch.BatchCommands.Add(Batched(figures));

        if (hasPrevious)
        {
            await using var previous = CreateFiguresCommand(
                query with { From = query.From - length, To = query.From },
                null);
            batch.BatchCommands.Add(Batched(previous));
        }

        await using var reader = await batch.ExecuteReaderAsync(cancellationToken);
        await reader.ReadAsync(cancellationToken);
        var traces = reader.GetInt32(0);
        var failed = reader.GetInt32(1);
        var slow = reader.GetInt32(2);
        var services = reader.GetInt32(3);

        // Said only when the window held more traces than were read, so the figures were counted among the newest.
        int? newestRead = query.ReadsNewest && reader.GetInt32(4) >= NewestLimit ? reader.GetInt32(4) : null;
        int? previousTraces = null;

        if (await reader.NextResultAsync(cancellationToken) && await reader.ReadAsync(cancellationToken))
        {
            previousTraces = reader.GetInt32(0);
        }

        return new TraceFigures(traces, failed, slow, p50, p95, services, previousTraces, newestRead);
    }

    /// <summary>
    /// Builds the statement that counts the roots of a window: all, failed, at least as slow as a duration, and their
    /// services. The plan tests explain it.
    /// </summary>
    /// <param name="query">The window and the filters.</param>
    /// <param name="slowFrom">The duration a slow trace takes at least; none counts as slow without it.</param>
    /// <returns>The command, without a connection, which the caller disposes.</returns>
    internal NpgsqlCommand CreateFiguresCommand(TraceQuery query, TimeSpan? slowFrom)
    {
        var command = dataSource.CreateCommand();
        var (with, source, filters) = Source(command, query);
        command.Parameters.AddWithValue(slowFrom is { } duration ? (long)duration.TotalMicroseconds : long.MaxValue);
        command.CommandText =
            $"{with}SELECT count(*)::int, count(*) FILTER (WHERE status = 2)::int, "
            + string.Create(
                CultureInfo.InvariantCulture,
                $"count(*) FILTER (WHERE duration_us >= ${command.Parameters.Count})::int, ")
            + "count(DISTINCT service_name)::int"
            + (query.ReadsNewest ? ", (SELECT count(*)::int FROM newest) " : " ")
            + $"FROM {source} WHERE {filters}";

        return command;
    }

    /// <inheritdoc />
    /// <remarks>One statement over the root-span indexes alone; the plan tests explain it.</remarks>
    public async Task<TraceCount> CountAsync(TraceQuery query, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(query);

        await using var connection = await OpenRootsAsync(query, cancellationToken);
        await using var built = CreateCountCommand(query);
        await using var command = On(connection, built);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        await reader.ReadAsync(cancellationToken);
        var traces = reader.GetInt32(0);

        // Said only when the window held more traces than were read, so the count is among the newest.
        int? newestRead = query.ReadsNewest && reader.GetInt32(1) >= NewestLimit ? reader.GetInt32(1) : null;

        return new TraceCount(traces, newestRead);
    }

    /// <summary>Builds the statement that counts the roots of a window. The plan tests explain it.</summary>
    /// <param name="query">The window and the filters.</param>
    /// <returns>The command, without a connection, which the caller disposes.</returns>
    internal NpgsqlCommand CreateCountCommand(TraceQuery query)
    {
        var command = dataSource.CreateCommand();
        var (with, source, filters) = Source(command, query);
        command.CommandText =
            $"{with}SELECT count(*)::int"
            + (query.ReadsNewest ? ", (SELECT count(*)::int FROM newest) " : " ")
            + $"FROM {source} WHERE {filters}";

        return command;
    }

    // The median and the 95th percentile of the newest roots the chart reads, by nearest rank as the chart has them.
    private async Task<(TimeSpan? P50, TimeSpan? P95)> PercentilesAsync(
        NpgsqlConnection connection,
        TraceQuery query,
        CancellationToken cancellationToken)
    {
        await using var built = CreateSpreadRootsCommand(query, "duration_us");
        built.CommandText =
            "SELECT percentile_disc(0.5) WITHIN GROUP (ORDER BY duration_us), "
            + "percentile_disc(0.95) WITHIN GROUP (ORDER BY duration_us) "
            + $"FROM ({built.CommandText}) AS newest";

        await using var command = On(connection, built);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        await reader.ReadAsync(cancellationToken);

        return reader.IsDBNull(0)
            ? (null, null)
            : (TimeSpan.FromMicroseconds(reader.GetInt64(0)), TimeSpan.FromMicroseconds(reader.GetInt64(1)));
    }

    // A batch takes its own commands; the statement and its parameters are copied from one built for plan tests.
    private static NpgsqlBatchCommand Batched(NpgsqlCommand command)
    {
        var batched = new NpgsqlBatchCommand(command.CommandText);

        foreach (NpgsqlParameter parameter in command.Parameters)
        {
            batched.Parameters.Add(parameter.Clone());
        }

        return batched;
    }

    // A command on a connection, with the statement and the parameters of one built for plan tests.
    private static NpgsqlCommand On(NpgsqlConnection connection, NpgsqlCommand built)
    {
        var command = new NpgsqlCommand(built.CommandText, connection);

        foreach (NpgsqlParameter parameter in built.Parameters)
        {
            command.Parameters.Add(parameter.Clone());
        }

        return command;
    }

    /// <summary>
    /// Opens a connection for a read of root spans. A read by span count (ADR 0057) looks up the counts of the newest
    /// 20,000 traces, which PostgreSQL prices high enough to compile with JIT, and compiling takes longer than the
    /// read: such a read runs in a transaction of its own with JIT off. Closing the connection rolls the transaction
    /// back, which ends the setting; the read changes nothing.
    /// </summary>
    /// <param name="query">The read.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The open connection, which the caller disposes.</returns>
    private async Task<NpgsqlConnection> OpenRootsAsync(TraceQuery query, CancellationToken cancellationToken)
    {
        var connection = await dataSource.OpenConnectionAsync(cancellationToken);

        if (!query.ReadsNewest)
        {
            return connection;
        }

        try
        {
            // Npgsql sends the BEGIN with the SET, in one round trip. The transaction stays open for the read, so it is
            // not disposed here: disposing the connection rolls it back.
            var transaction = await connection.BeginTransactionAsync(cancellationToken);
            await using var command = new NpgsqlCommand("SET LOCAL jit = off", connection, transaction);
            await command.ExecuteNonQueryAsync(cancellationToken);

            return connection;
        }
        catch
        {
            await connection.DisposeAsync();

            throw;
        }
    }

    /// <summary>
    /// Builds the read of the root spans the duration chart, its figures, and the slowest services count: the newest
    /// <see cref="DurationsRead"/> of the window when that is all of them, else as many spread over the whole window,
    /// the newest few of each of <see cref="_spreadSlots"/> equal slots. The newest alone would cover only the last
    /// hours of a busy day and leave the rest of the chart empty. Each slot seeks in the root index, so the cost has
    /// the same bound however busy the window was. A read among the newest traces (span counts, attributes) stays as
    /// it is.
    /// </summary>
    /// <param name="query">The window and the filters.</param>
    /// <param name="columns">The columns read.</param>
    /// <returns>The command, which the caller runs on its connection.</returns>
    internal NpgsqlCommand CreateSpreadRootsCommand(TraceQuery query, string columns)
    {
        if (query.ReadsNewest)
        {
            return CreateRootsCommand(query, columns, DurationsRead, paged: false);
        }

        var command = dataSource.CreateCommand();
        var filters = RootFilters(command, query);
        var slots = Math.Min(_spreadSlots, DurationsRead);

        command.Parameters.AddWithValue(DurationsRead);
        var limit = $"${command.Parameters.Count}";
        command.Parameters.AddWithValue(slots);
        var count = $"${command.Parameters.Count}";
        command.Parameters.AddWithValue((query.To - query.From) / slots);
        var length = $"${command.Parameters.Count}";
        command.Parameters.AddWithValue(DurationsRead / slots);
        var each = $"${command.Parameters.Count}";

        // The newest first; only when they fill the read does the window hold more, and PostgreSQL reads the slots,
        // which the one-time filter otherwise skips. $1 is the window's start, as the filters have it.
        command.CommandText =
            $"WITH newest AS MATERIALIZED (SELECT {columns} FROM storage.span WHERE {filters} "
            + $"ORDER BY start_time DESC, span_id DESC LIMIT {limit}) "
            + $"SELECT {columns} FROM newest WHERE (SELECT count(*) FROM newest) < {limit} "
            + $"UNION ALL SELECT spread.* FROM generate_series(0, {count} - 1) AS slot(i) "
            + $"CROSS JOIN LATERAL (SELECT {columns} FROM storage.span WHERE {filters} "
            + $"AND start_time >= $1 + slot.i * {length} AND start_time < $1 + (slot.i + 1) * {length} "
            + $"ORDER BY start_time DESC, span_id DESC LIMIT {each}) AS spread "
            + $"WHERE (SELECT count(*) FROM newest) >= {limit}";

        return command;
    }

    /// <summary>
    /// Builds the statement over root spans: the window, the filters, the order, and the page after a cursor. Each
    /// order is spelled as the root-span index that holds it is made, so a page is read from that index in order,
    /// either way; the plan tests explain it. A read by span count chooses among the newest roots first (ADR 0057).
    /// </summary>
    /// <param name="query">The window, filters, order, and cursor.</param>
    /// <param name="columns">The columns to read; all are in the root-span indexes.</param>
    /// <param name="limit">The most rows.</param>
    /// <param name="paged">
    /// Whether this is a page of the list, in the query's order after its cursor. Otherwise the newest roots are read,
    /// the bound the chart, the services, and the figures share.
    /// </param>
    /// <returns>The command, without a connection, which the caller disposes.</returns>
    internal NpgsqlCommand CreateRootsCommand(TraceQuery query, string columns, int limit, bool paged)
    {
        var command = dataSource.CreateCommand();
        var (with, source, filters) = Source(command, query);
        var sort = paged ? query.Order : TraceSort.Newest;
        var order = RootOrder.Of(sort);
        string sql;

        if (paged && query.After is { } after && order.Ties.Length == 0)
        {
            // Every key runs one way, so one row comparison continues the order exactly, and the index seeks to it.
            var keyset = Keyset(command, order.Keys, after, sort.Descending ? "<" : ">");
            command.Parameters.AddWithValue(limit);
            sql = $"{with}SELECT {columns} FROM {source} WHERE {filters} AND {keyset} "
                + $"ORDER BY {order.By} LIMIT ${command.Parameters.Count}";
        }
        else if (paged && query.After is { } next)
        {
            // The ties run against the key, which no row comparison can say: the rest of the cursor's key comes
            // first, then the keys after it. Each part seeks in the index and reads in order; the outer sort has at
            // most two pages to put together.
            var key = order.Keys[0];
            var value = Value(command, key, next);
            var ties = Keyset(command, order.Ties, next, sort.Descending ? ">" : "<");
            command.Parameters.AddWithValue(limit);
            var count = $"${command.Parameters.Count}";
            sql = $"{with}SELECT * FROM ("
                + $"(SELECT {columns} FROM {source} WHERE {filters} AND {key} = {value} AND {ties} "
                + $"ORDER BY {order.By} LIMIT {count}) UNION ALL "
                + $"(SELECT {columns} FROM {source} WHERE {filters} AND {key} {(sort.Descending ? "<" : ">")} {value} "
                + $"ORDER BY {order.By} LIMIT {count})) AS page ORDER BY {order.By} LIMIT {count}";
        }
        else
        {
            command.Parameters.AddWithValue(limit);
            sql = $"{with}SELECT {columns} FROM {source} WHERE {filters} "
                + $"ORDER BY {order.By} LIMIT ${command.Parameters.Count}";
        }

        command.CommandText = sql;

        return command;
    }

    /// <summary>
    /// Where a read of root spans takes its rows from: the root spans of the window, or, when it orders or filters by
    /// span count (ADR 0057) or by an attribute any span may carry (ADR 0058), the newest of them with their counts.
    /// </summary>
    /// <param name="command">The command the parameters are added to.</param>
    /// <param name="query">The window and the filters.</param>
    /// <returns>A <c>WITH</c> clause, empty or ending in a space; the relation; and the conditions on it.</returns>
    private (string With, string Source, string Filters) Source(NpgsqlCommand command, TraceQuery query)
    {
        var filters = RootFilters(command, query);

        if (!query.ReadsNewest)
        {
            return ("", "storage.span", filters);
        }

        command.Parameters.AddWithValue(NewestLimit);

        // The newest roots through the newest-first index, then each one's count by its trace ID on the days its spans
        // can have started; a trace with no count yet, which only a race with its writer leaves, has none.
        var with =
            $"WITH newest AS MATERIALIZED (SELECT {_listColumns} FROM storage.span WHERE {filters} "
            + $"ORDER BY start_time DESC, span_id DESC LIMIT ${command.Parameters.Count}), "
            + "counted AS (SELECT newest.*, coalesce((SELECT sum(counts.spans) FROM storage.trace_spans AS counts "
            + "WHERE counts.trace_id = newest.trace_id "
            + "AND counts.day >= date_trunc('day', newest.start_time - interval '30 minutes', 'UTC') "
            + "AND counts.day <= newest.start_time + newest.duration_us * interval '1 microsecond' "
            + "+ interval '30 minutes'), 0)::int AS spans, "
            + "(SELECT count(*)::int FROM newest) AS newest_read FROM newest) ";
        var counts = "true";

        if (query.MinSpans is { } min)
        {
            counts += Condition(command, "spans >= {0}", min);
        }

        if (query.MaxSpans is { } max)
        {
            counts += Condition(command, "spans <= {0}", max);
        }

        if (query.SpanAttributes is { Count: > 0 } attributes)
        {
            counts += AnySpan(command, query, attributes);
        }

        return (with, "counted", counts);
    }

    // A row comparison of the keys with the cursor's values, such as (start_time, span_id) < ($3, $4).
    private static string Keyset(NpgsqlCommand command, string[] keys, TraceListCursor after, string comparison)
    {
        var values = keys.Select(key => Value(command, key, after)).ToList();

        return $"({string.Join(", ", keys)}) {comparison} ({string.Join(", ", values)})";
    }

    // The cursor's value of one key, as a parameter.
    private static string Value(NpgsqlCommand command, string key, TraceListCursor after)
    {
        switch (key)
        {
            case "start_time":
                command.Parameters.AddWithValue(after.Start);
                break;
            case "span_id":
                command.Parameters.AddWithValue(Convert.FromHexString(after.SpanId));
                break;
            case "trace_id":
                command.Parameters.AddWithValue(Convert.FromHexString(after.TraceId));
                break;
            case "duration_us":
                command.Parameters.AddWithValue((long)after.Duration.TotalMicroseconds);
                break;
            case RootOrder.Failed:
                command.Parameters.AddWithValue(after.Failed);
                break;
            case "spans":
                command.Parameters.AddWithValue(after.Spans);
                break;
            default:
                command.Parameters.AddWithValue(after.Text ?? "");
                break;
        }

        return string.Create(CultureInfo.InvariantCulture, $"${command.Parameters.Count}");
    }

    /// <inheritdoc />
    /// <remarks>
    /// Reads the service's newest server spans of the window through its service index, then its client spans of
    /// those traces through the trace index, so the cost has the bound of the requests read however busy the window
    /// was (ADR 0035).
    /// </remarks>
    public async Task<RouteCalls> RouteCallsAsync(
        TraceQuery query,
        int maxRequests,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(query);

        await using var command = CreateRouteCallsCommand(query, maxRequests);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var calls = new List<RouteCall>();
        var requests = 0;

        while (await reader.ReadAsync(cancellationToken))
        {
            requests = reader.GetInt32(0);

            // A window without client spans still answers one row, with how many requests were read.
            if (reader.IsDBNull(1))
            {
                continue;
            }

            calls.Add(new RouteCall(
                reader.GetString(1),
                reader.IsDBNull(2) ? null : reader.GetString(2),
                reader.GetBoolean(3) ? RouteCallKind.Database : RouteCallKind.Http,
                reader.GetString(4),
                reader.GetInt32(5),
                reader.GetInt32(6),
                reader.GetInt32(7),
                reader.GetInt32(8),
                TimeSpan.FromMicroseconds(reader.GetInt64(9)),
                TimeSpan.FromMicroseconds(reader.GetInt64(10)),
                reader.GetBoolean(11)));
        }

        return new RouteCalls(requests, calls);
    }

    /// <summary>
    /// Builds the statement behind <see cref="RouteCallsAsync"/>: the service's newest requests, its server spans
    /// whether a trace starts with them or another service called it, then its own client spans of the same trace
    /// while each request ran, grouped by route and by statement or host, the longest together first.
    /// </summary>
    /// <param name="query">The window, the service, and the environment.</param>
    /// <param name="maxRequests">The most requests read.</param>
    /// <returns>The command; the caller disposes it.</returns>
    internal NpgsqlCommand CreateRouteCallsCommand(TraceQuery query, int maxRequests)
    {
        ArgumentNullException.ThrowIfNull(query);

        var command = dataSource.CreateCommand();
        var requests = new StringBuilder("kind = 2 AND start_time >= $1 AND start_time < $2");
        command.Parameters.AddWithValue(query.From);
        command.Parameters.AddWithValue(query.To);
        requests.Append(Condition(command, "service_name = ANY({0})", (query.Services ?? []).ToArray()));

        if (query.Environments is { } environments)
        {
            requests.Append(Condition(command, "environment = ANY({0})", environments.ToArray()));
        }

        // The blocks a person sees (ADR 0047): a request of a service they see, or from a host they see.
        BlockConditions.Append(requests, command, query.Blocks, "1", "service_name", host: "host_name");

        command.Parameters.AddWithValue(maxRequests);
        var limit = command.Parameters.Count;
        command.Parameters.AddWithValue(query.To + _traceMargin);
        var to = command.Parameters.Count;

        // A client span is a database call when it carries any database attribute, in the old or the new conventions;
        // otherwise it is a call to the host it names. Only the service's own client spans count, and only while the
        // request ran, so a service called twice in one trace does not count the other call's work, and the work of
        // the services it called stays theirs. The window function counts each target's calls per request.
        command.CommandText =
            $"""
            WITH requests AS (
                SELECT trace_id, span_id, service_name, start_time,
                       start_time + make_interval(secs => duration_us / 1000000.0) AS ends_at,
                       coalesce(attributes ->> 'http.route', '(none)') AS route,
                       coalesce(attributes ->> 'http.request.method', attributes ->> 'http.method') AS method
                FROM storage.span
                WHERE {requests}
                ORDER BY start_time DESC
                LIMIT ${limit}),
            routes AS (SELECT route, method, count(*)::int AS requests FROM requests GROUP BY 1, 2),
            calls AS (
                SELECT r.route, r.method, r.span_id AS request, s.duration_us, d.database,
                       CASE WHEN d.database
                            THEN coalesce(s.attributes ->> 'db.query.summary', s.attributes ->> 'db.query.text',
                                          s.attributes ->> 'db.statement', s.name)
                            ELSE s.attributes ->> 'server.address' END AS target,
                       d.database AND s.attributes ? 'db.query.summary' AS summarized
                FROM requests r
                JOIN storage.span s ON s.trace_id = r.trace_id
                CROSS JOIN LATERAL (SELECT s.attributes ?| array['db.query.summary', 'db.query.text', 'db.statement',
                                                                 'db.system.name', 'db.system', 'db.operation.name']
                                           AS database) d
                WHERE s.kind = 3 AND s.service_name = r.service_name
                  AND s.start_time >= r.start_time AND s.start_time <= r.ends_at
                  AND s.start_time >= $1 AND s.start_time < ${to}),
            counted AS (
                SELECT *, count(*) OVER (PARTITION BY route, method, database, target, request) AS per_request
                FROM calls WHERE target IS NOT NULL),
            grouped AS (
                SELECT route, method, database, target, count(DISTINCT request)::int AS requests,
                       count(*)::int AS calls,
                       max(per_request)::int AS most, sum(duration_us)::bigint AS total,
                       percentile_disc(0.95) WITHIN GROUP (ORDER BY duration_us)::bigint AS p95,
                       bool_and(summarized) AS summarized
                FROM counted GROUP BY 1, 2, 3, 4)
            SELECT (SELECT count(*)::int FROM requests), g.route, g.method, g.database, g.target, rt.requests,
                   g.requests, g.calls, g.most, g.total, g.p95, coalesce(g.summarized, false)
            FROM (SELECT 1) AS one
            LEFT JOIN grouped g ON true
            LEFT JOIN routes rt ON rt.route = g.route AND rt.method IS NOT DISTINCT FROM g.method
            ORDER BY g.total DESC NULLS LAST, g.route, g.target
            LIMIT 200
            """;

        return command;
    }

    /// <summary>
    /// Adds the conditions on root spans of a query's window and filters to a command's parameters.
    /// </summary>
    /// <param name="command">The command the parameters are added to, numbered from its first.</param>
    /// <param name="query">The window and the filters.</param>
    /// <returns>The conditions, for a <c>WHERE</c> clause.</returns>
    private static string RootFilters(NpgsqlCommand command, TraceQuery query)
    {
        var sql = new StringBuilder("parent_span_id IS NULL AND start_time >= $1 AND start_time < $2");

        command.Parameters.AddWithValue(query.From);
        command.Parameters.AddWithValue(query.To);

        if (query.Services is { Count: > 0 } services)
        {
            sql.Append(Condition(command, "service_name = ANY({0})", services.ToArray()));
        }

        if (query.Environments is { } environments)
        {
            sql.Append(Condition(command, "environment = ANY({0})", environments.ToArray()));
        }

        // The blocks a person sees (ADR 0047): a root span of a service they see, or from a host they see.
        BlockConditions.Append(sql, command, query.Blocks, "1", "service_name", host: "host_name");

        if (query.FailedOnly)
        {
            sql.Append(" AND status = 2");
        }

        if (query.NotFailed)
        {
            sql.Append(" AND status <> 2");
        }

        if (query.MinDuration is { } min)
        {
            sql.Append(Condition(command, "duration_us >= {0}", (long)min.TotalMicroseconds));
        }

        if (query.MaxDuration is { } max)
        {
            sql.Append(Condition(command, "duration_us <= {0}", (long)max.TotalMicroseconds));
        }

        if (!string.IsNullOrWhiteSpace(query.Name))
        {
            // The text is a parameter, and its LIKE wildcards are escaped, so it only ever matches itself.
            sql.Append(Condition(command, "name ILIKE '%' || {0} || '%'", EscapeLike(query.Name.Trim())));
        }

        // Explore's words (ADR 0058): each one must be in the name, so they narrow as the words of logs do.
        foreach (var word in query.Words ?? [])
        {
            if (!string.IsNullOrWhiteSpace(word))
            {
                sql.Append(Condition(command, "name ILIKE '%' || {0} || '%'", EscapeLike(word.Trim())));
            }
        }

        if (query.Hosts is { Count: > 0 } hosts)
        {
            sql.Append(Condition(command, "host_name = ANY({0})", hosts.ToArray()));
        }

        if (query.TraceId is { Length: 32 } traceId && traceId.All(char.IsAsciiHexDigit))
        {
            sql.Append(Condition(command, "trace_id = {0}", Convert.FromHexString(traceId)));
        }

        if (query.Attributes is { Count: > 0 } attributes)
        {
            command.Parameters.AddWithValue(NpgsqlDbType.Jsonb, JsonSerializer.Serialize(attributes));
            sql.Append(CultureInfo.InvariantCulture, $" AND attributes @> ${command.Parameters.Count}");
        }

        return sql.ToString();
    }

    /// <summary>
    /// Keeps the newest roots whose trace has, for each attribute, a span that carries it (ADR 0058). Each root's trace
    /// is probed through the trace ID index, on the days its spans can have started, and the probe stops at the first
    /// span that carries the value: at most one probe per root read, so a value millions of spans carry costs no more
    /// than a rare one. Only the spans of the environments and blocks the person sees count (ADR 0047), so a value on
    /// a span they cannot see says nothing about the traces they can. The plan tests explain it.
    /// </summary>
    /// <param name="command">The command the parameters are added to.</param>
    /// <param name="query">The window, the scope, and the attributes.</param>
    /// <param name="attributes">The attributes, each of which any span of the trace may carry.</param>
    /// <returns>The conditions on the newest roots, each starting with <c>AND</c>.</returns>
    private static string AnySpan(
        NpgsqlCommand command,
        TraceQuery query,
        IReadOnlyList<KeyValuePair<string, string>> attributes)
    {
        // The window's days and the margin around them bound the partitions when the statement is planned; each
        // root's own start and duration bound them again when it is probed.
        var spans = new StringBuilder(" AND carrying.start_time >= ");
        spans.Append(Parameter(command, query.From - _traceMargin));
        spans.Append(" AND carrying.start_time < ");
        spans.Append(Parameter(command, query.To + _traceMargin));
        spans.Append(
            " AND carrying.start_time >= counted.start_time - interval '30 minutes'"
                + " AND carrying.start_time <= counted.start_time + counted.duration_us * interval '1 microsecond'"
                + " + interval '30 minutes'");

        if (query.Environments is { } environments)
        {
            spans.Append(Condition(command, "carrying.environment = ANY({0})", environments.ToArray()));
        }

        BlockConditions.Append(
            spans,
            command,
            query.Blocks,
            "1",
            "carrying.service_name",
            host: "carrying.host_name",
            environment: "carrying.environment");

        var sql = new StringBuilder();

        foreach (var attribute in attributes)
        {
            var key = Parameter(command, attribute.Key);
            var value = Parameter(command, attribute.Value);

            // The value is read with ->>, which the attribute index cannot answer, so only the trace ID index can drive
            // the probe: with the index of the attributes beside it, PostgreSQL may read all the spans that carry a
            // common value for each root. OFFSET 0 keeps the probe a probe: without it PostgreSQL may turn it into a
            // join with every span that carries the value. Attribute values are strings, so ->> matches as @> would.
            sql.Append(
                CultureInfo.InvariantCulture,
                $" AND EXISTS (SELECT 1 FROM storage.span AS carrying WHERE carrying.trace_id = counted.trace_id "
                    + $"AND carrying.attributes ->> {key} = {value}{spans} OFFSET 0)");
        }

        return sql.ToString();
    }

    // Adds a value as the command's next parameter and returns its placeholder, such as $7.
    private static string Parameter(NpgsqlCommand command, object value)
    {
        command.Parameters.AddWithValue(value);

        return string.Create(CultureInfo.InvariantCulture, $"${command.Parameters.Count}");
    }

    /// <summary>Adds each listed trace's span count, failures, cause, and services, in one round trip.</summary>
    private async Task<List<TraceSummary>> CountOthersAsync(List<TraceSummary> roots, CancellationToken token)
    {
        if (roots.Count == 0)
        {
            return roots;
        }

        var ids = roots.Select(root => Convert.FromHexString(root.TraceId)).ToArray();
        var from = roots.Min(root => root.Start) - _traceMargin;
        var to = roots.Max(root => root.Start + root.Duration) + _traceMargin;
        var services = new Dictionary<string, List<(string Service, int Spans, int Failed)>>(StringComparer.Ordinal);
        var failures = new Dictionary<string, List<FailedSpan>>(StringComparer.Ordinal);

        await using var batch = dataSource.CreateBatch();
        batch.BatchCommands.Add(Command(_servicesOfTraces, ids, from, to));
        batch.BatchCommands.Add(Command(_failuresOfTraces, ids, from, to));

        await using (var reader = await batch.ExecuteReaderAsync(token))
        {
            while (await reader.ReadAsync(token))
            {
                var traceId = Hex(reader, 0);

                if (!services.TryGetValue(traceId, out var list))
                {
                    services[traceId] = list = [];
                }

                list.Add((reader.GetString(1), reader.GetInt32(2), reader.GetInt32(3)));
            }

            await reader.NextResultAsync(token);

            while (await reader.ReadAsync(token))
            {
                var traceId = Hex(reader, 0);

                if (!failures.TryGetValue(traceId, out var list))
                {
                    failures[traceId] = list = [];
                }

                list.Add(new FailedSpan(
                    Hex(reader, 1),
                    reader.IsDBNull(2) ? null : Hex(reader, 2),
                    reader.GetString(3),
                    reader.GetString(4),
                    reader.IsDBNull(6) ? null : reader.GetString(6),
                    reader.IsDBNull(5) ? null : reader.GetString(5),
                    Statement(reader)));
            }
        }

        return roots.Select(root =>
        {
            var shares = services.GetValueOrDefault(root.TraceId) ?? [];

            return root with
            {
                Spans = shares.Sum(share => share.Spans),
                FailedSpans = shares.Sum(share => share.Failed),
                Cause = Cause(failures.GetValueOrDefault(root.TraceId)),
                Services = shares
                    .OrderByDescending(share => share.Spans)
                    .ThenBy(share => share.Service, StringComparer.Ordinal)
                    .Select(share => new TraceServiceShare(share.Service, share.Spans))
                    .ToList(),
            };
        }).ToList();

        NpgsqlBatchCommand Command(string sql, byte[][] traceIds, DateTimeOffset start, DateTimeOffset end)
        {
            var command = new NpgsqlBatchCommand(sql);
            command.Parameters.AddWithValue(traceIds);
            command.Parameters.AddWithValue(start);
            command.Parameters.AddWithValue(end);

            return command;
        }
    }

    /// <summary>
    /// The deepest failure: a failed span none of whose children failed, so the cause rather than the requests that
    /// passed the failure on; the earliest such span when there are several. Spans with an exception come first,
    /// because an exception explains more than a bare status such as "timeout" on the call below it.
    /// </summary>
    private static TraceFailure? Cause(List<FailedSpan>? failed)
    {
        if (failed is not { Count: > 0 })
        {
            return null;
        }

        var explained = failed.Where(span => span.Exception is not null).ToList();
        var pool = explained.Count > 0 ? explained : failed;
        var parents = pool.Select(span => span.ParentId).OfType<string>().ToHashSet(StringComparer.Ordinal);
        var cause = pool.FirstOrDefault(span => !parents.Contains(span.SpanId)) ?? pool[0];

        return new TraceFailure(
            cause.Service,
            cause.Name,
            cause.Exception ?? cause.StatusMessage ?? cause.Name,
            SensitiveData.SpanName(cause.Name, cause.Statement, showSqlText: false));
    }

    // The statement attributes of a failed span, so its name can be told apart from its statement (ADR 0047).
    private static Dictionary<string, string> Statement(NpgsqlDataReader reader)
    {
        var attributes = new Dictionary<string, string>(StringComparer.Ordinal);

        foreach (var (column, key) in new[] { (7, "db.query.text"), (8, "db.query.summary"), (9, "db.system") })
        {
            if (!reader.IsDBNull(column))
            {
                attributes[key] = reader.GetString(column);
            }
        }

        return attributes;
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<Span>> ClickTracesAsync(
        TraceQuery query,
        int maxTraces,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(query);

        await using var command = CreateClickTracesCommand(query, maxTraces);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var spans = new List<Span>();

        while (await reader.ReadAsync(cancellationToken))
        {
            spans.Add(ReadSpan(reader));
        }

        return spans;
    }

    /// <summary>
    /// Builds the statement behind <see cref="ClickTracesAsync"/>: the newest root spans of the window that a browser
    /// of the service sent, read through the root-span index by service and start, then every span of those traces
    /// through the trace index, within the trace margin of the window.
    /// </summary>
    /// <param name="query">The window, the service, the environments, and the blocks the person sees.</param>
    /// <param name="maxTraces">The most traces read.</param>
    /// <returns>The command; the caller disposes it.</returns>
    internal NpgsqlCommand CreateClickTracesCommand(TraceQuery query, int maxTraces)
    {
        ArgumentNullException.ThrowIfNull(query);

        var command = dataSource.CreateCommand();
        var roots = new StringBuilder(
            "parent_span_id IS NULL AND start_time >= $1 AND start_time < $2 "
            + "AND resource_attributes ->> 'telemetry.sdk.language' = 'webjs'");
        command.Parameters.AddWithValue(query.From);
        command.Parameters.AddWithValue(query.To);
        roots.Append(Condition(command, "service_name = ANY({0})", (query.Services ?? []).ToArray()));

        if (query.Environments is { } environments)
        {
            roots.Append(Condition(command, "environment = ANY({0})", environments.ToArray()));
        }

        // The blocks a person sees (ADR 0047): a click of a service they see.
        BlockConditions.Append(roots, command, query.Blocks, "1", "service_name", host: "host_name");

        command.Parameters.AddWithValue(maxTraces);
        var limit = command.Parameters.Count;
        command.Parameters.AddWithValue(query.From - _traceMargin);
        var from = command.Parameters.Count;
        command.Parameters.AddWithValue(query.To + _traceMargin);
        var to = command.Parameters.Count;

        command.CommandText =
            $"""
            WITH clicks AS (
                SELECT trace_id
                FROM storage.span
                WHERE {roots}
                ORDER BY start_time DESC, span_id DESC
                LIMIT ${limit})
            SELECT {_spanColumns}
            FROM storage.span
            WHERE trace_id IN (SELECT trace_id FROM clicks)
              AND start_time >= ${from} AND start_time < ${to}
            ORDER BY trace_id, start_time, span_id
            """;

        return command;
    }

    /// <summary>Builds the statement that reads every span of a trace. The plan tests explain it.</summary>
    /// <param name="traceId">The trace ID as bytes.</param>
    /// <param name="from">The start of the days to read, or <see langword="null"/> for every day kept.</param>
    /// <param name="to">The end of the days to read.</param>
    /// <returns>The command, which the caller disposes.</returns>
    internal NpgsqlCommand CreateTraceCommand(byte[] traceId, DateTimeOffset? from, DateTimeOffset? to)
    {
        var command = dataSource.CreateCommand(
            from is null
                ? $"SELECT {_spanColumns} FROM storage.span WHERE trace_id = $1 ORDER BY start_time, span_id"
                : $"SELECT {_spanColumns} FROM storage.span "
                    + "WHERE trace_id = $1 AND start_time >= $2 AND start_time < $3 ORDER BY start_time, span_id");
        command.Parameters.AddWithValue(traceId);

        if (from is not null)
        {
            command.Parameters.AddWithValue(from.Value);
            command.Parameters.AddWithValue(to!.Value);
        }

        return command;
    }

    private async Task<IReadOnlyList<Span>> ReadTraceAsync(
        byte[] traceId,
        DateTimeOffset? from,
        DateTimeOffset? to,
        CancellationToken cancellationToken)
    {
        await using var command = CreateTraceCommand(traceId, from, to);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var spans = new List<Span>();

        while (await reader.ReadAsync(cancellationToken))
        {
            spans.Add(ReadSpan(reader));
        }

        return spans;
    }

    private static Span ReadSpan(NpgsqlDataReader reader) => new(
        Hex(reader, 0),
        Hex(reader, 1),
        reader.IsDBNull(2) ? null : Hex(reader, 2),
        reader.GetString(3),
        (SpanKind)reader.GetInt16(4),
        reader.GetFieldValue<DateTimeOffset>(5),
        TimeSpan.FromMicroseconds(reader.GetInt64(6)),
        (SpanStatus)reader.GetInt16(7),
        reader.IsDBNull(8) ? null : reader.GetString(8),
        reader.GetString(9),
        reader.IsDBNull(10) ? null : reader.GetString(10),
        reader.IsDBNull(11) ? null : reader.GetString(11),
        Attributes(reader.GetString(12)),
        Attributes(reader.GetString(13)),
        Events(reader.GetString(14)),
        Links(reader.GetString(15)),
        new SpanDropped(reader.GetInt32(16), reader.GetInt32(17), reader.GetInt32(18)));

    private static Dictionary<string, string> Attributes(string json) =>
        JsonSerializer.Deserialize<Dictionary<string, string>>(json) ?? [];

    private static List<SpanEvent> Events(string json)
    {
        using var document = JsonDocument.Parse(json);

        return document.RootElement.EnumerateArray()
            .Select(@event => new SpanEvent(
                @event.GetProperty("time").GetDateTimeOffset(),
                @event.GetProperty("name").GetString() ?? string.Empty,
                Attributes(@event.GetProperty("attributes").GetRawText())))
            .ToList();
    }

    private static List<SpanLink> Links(string json)
    {
        using var document = JsonDocument.Parse(json);

        return document.RootElement.EnumerateArray()
            .Select(link => new SpanLink(
                link.GetProperty("traceId").GetString() ?? string.Empty,
                link.GetProperty("spanId").GetString() ?? string.Empty,
                Attributes(link.GetProperty("attributes").GetRawText())))
            .ToList();
    }

    private static string Hex(NpgsqlDataReader reader, int ordinal) =>
        Convert.ToHexStringLower(reader.GetFieldValue<byte[]>(ordinal));

    private static string EscapeLike(string text) =>
        text.Replace("\\", "\\\\", StringComparison.Ordinal)
            .Replace("%", "\\%", StringComparison.Ordinal)
            .Replace("_", "\\_", StringComparison.Ordinal);

    private static string Condition(NpgsqlCommand command, string template, object value)
    {
        command.Parameters.AddWithValue(value);

        return " AND " + string.Format(CultureInfo.InvariantCulture, template, $"${command.Parameters.Count}");
    }

    private static Task WriteNullableAsync(NpgsqlBinaryImporter writer, string? value, CancellationToken token) =>
        value is null ? writer.WriteNullAsync(token) : writer.WriteAsync(value, NpgsqlDbType.Text, token);

    /// <summary>A failed span of a listed trace, for finding the cause.</summary>
    private sealed record FailedSpan(
        string SpanId,
        string? ParentId,
        string Service,
        string Name,
        string? Exception,
        string? StatusMessage,
        IReadOnlyDictionary<string, string> Statement);
}
