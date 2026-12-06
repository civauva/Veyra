using System.Collections.Concurrent;
using System.Globalization;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Npgsql;
using NpgsqlTypes;
using Veyra.Core.Alerts;
using Veyra.Core.Metrics;
using Veyra.Core.Security;
using Veyra.Core.Telemetry;
using Veyra.Storage.Ingest;
using Veyra.Storage.Schema;

namespace Veyra.Storage.Metrics;

/// <summary>
/// Writes metric points to <c>storage.metric_series</c> and <c>storage.metric_point</c>, and reads them back
/// (ADR 0010).
/// </summary>
/// <remarks>
/// <para>
/// Series IDs are cached in memory, so a steady stream of points needs no series lookups at all. The cache holds at
/// most the series limit. Retention clears it after deleting series, so no point is ever written for a deleted one.
/// </para>
/// <para>
/// Reads take each part of their window from the coarsest level that gives their buckets (ADR 0015): hourly or
/// 5-minute rollups, and the points where nothing is rolled up yet. A point that arrives for a time already rolled up
/// marks its hour, which is read from the points until <see cref="MetricRollups"/> rolls it up again.
/// </para>
/// </remarks>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
/// <param name="options">The Storage settings with the series limit and retention.</param>
/// <param name="clock">The clock for first and last seen times.</param>
/// <param name="logger">Receives a warning when points are dropped at the series limit.</param>
internal sealed partial class MetricStore(
    NpgsqlDataSource dataSource,
    IOptionsMonitor<StorageOptions> options,
    TimeProvider clock,
    ILogger<MetricStore> logger) : IMetricWriter, IMetricSearch
{
    private const string _copyCommand =
        """
        COPY storage.metric_point
            (series_id, timestamp, start_timestamp, value, count, sum, min, max, bounds, bucket_counts)
        FROM STDIN (FORMAT BINARY)
        """;

    private const string _seriesColumns =
        "id, name, kind, unit, description, temporality, monotonic, service_name, environment, host_name, "
        + "resource_attributes::text, attributes::text, first_seen, last_seen, block_kind, block_name";

    // How often a series' last-seen time is refreshed while points keep arriving.
    private static readonly TimeSpan _lastSeenRefresh = TimeSpan.FromMinutes(1);

    // How often the warning about dropped points may repeat.
    private static readonly TimeSpan _dropWarningInterval = TimeSpan.FromMinutes(5);

    private static readonly TimeSpan _hour = TimeSpan.FromHours(1);

    // How long the list of blocks is shared between reads (VEY-172): the Overview, the resource lists, and the map ask
    // it within the same second, so it is read once for them all. A new series drops it, so a new block shows at once.
    private static readonly TimeSpan _blocksKeptFor = TimeSpan.FromSeconds(10);

    // How far before now a window may end and still be answered from the shared list: a browser's clock runs a little
    // apart from the server's, so "now" arrives a moment early. Blocks first seen after the window are left out.
    private static readonly TimeSpan _blocksNowSlack = TimeSpan.FromMinutes(1);

    private static readonly AlertBlockKind[] _everyKind = Enum.GetValues<AlertBlockKind>();

    private readonly RecentAnswer<IReadOnlyList<MetricBlockSeen>> _recentBlocks = new(clock, _blocksKeptFor);

    private readonly Lock _pastBlocksGate = new();

    // The blocks of the last window of the past asked for, shared the same way (VEY-174): an Overview over a chosen
    // range asks for several kinds with the same end. One slot is enough, as a screen asks for one range at a time.
    private PastBlocks? _pastBlocks;

    // The point rate covers this much time.
    private static readonly TimeSpan _rateWindow = TimeSpan.FromMinutes(5);

    private readonly ConcurrentDictionary<string, CachedSeries> _known = new(StringComparer.Ordinal);

    private readonly ConcurrentQueue<(DateTimeOffset At, int Points)> _written = new();

    private readonly Lock _limitLock = new();

    private int? _seriesCount;

    private DateTimeOffset _lastDropWarning = DateTimeOffset.MinValue;

    /// <inheritdoc />
    public async Task<MetricWriteResult> WriteAsync(
        IReadOnlyList<MetricPoint> points,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(points);

        if (points.Count == 0)
        {
            return new MetricWriteResult(0, 0);
        }

        var now = clock.GetUtcNow();
        var hashes = points.Select(MetricSeriesIdentity.Of).ToArray();
        var keys = hashes.Select(Convert.ToHexString).ToArray();

        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);

        await ResolveSeriesAsync(connection, points, hashes, keys, now, cancellationToken);
        await RefreshLastSeenAsync(connection, keys, now, cancellationToken);

        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);
        var rolledUpTo = await LockRollupStateAsync(connection, cancellationToken);
        var stored = new List<(DateTimeOffset At, string? Environment)>(points.Count);
        var droppedNames = new SortedSet<string>(StringComparer.Ordinal);
        var lateHours = new SortedSet<DateTimeOffset>();

        await using (var writer = await connection.BeginBinaryImportAsync(_copyCommand, cancellationToken))
        {
            for (var index = 0; index < points.Count; index++)
            {
                if (!_known.TryGetValue(keys[index], out var series))
                {
                    droppedNames.Add(points[index].Name);

                    continue;
                }

                await WritePointAsync(writer, series.Id, points[index], cancellationToken);
                stored.Add((points[index].Timestamp, points[index].Environment));

                if (points[index].Timestamp < rolledUpTo)
                {
                    lateHours.Add(TimeBins.Floor(points[index].Timestamp, _hour));
                }
            }

            await writer.CompleteAsync(cancellationToken);
        }

        await MarkLateHoursAsync(connection, lateHours, cancellationToken);

        // Only the points stored are counted, in the same transaction, so the counts never disagree with them.
        await IngestCounts.AddAsync(connection, IngestSignal.Points, stored, cancellationToken);
        await transaction.CommitAsync(cancellationToken);

        _written.Enqueue((now, stored.Count));

        var dropped = points.Count - stored.Count;

        if (dropped > 0)
        {
            WarnAboutDropped(dropped, droppedNames, now);
        }

        return new MetricWriteResult(stored.Count, dropped);
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<MetricSeries>> FindSeriesAsync(
        MetricSeriesQuery query,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(query);

        await using var command = CreateFindCommand(query);
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        command.Connection = connection;

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        var series = new List<MetricSeries>();

        while (await reader.ReadAsync(cancellationToken))
        {
            series.Add(new MetricSeries(
                Id: reader.GetInt64(0),
                Name: reader.GetString(1),
                Kind: (MetricKind)reader.GetInt16(2),
                Unit: reader.GetString(3),
                Description: reader.GetString(4),
                Temporality: (MetricTemporality)reader.GetInt16(5),
                Monotonic: reader.GetBoolean(6),
                ServiceName: reader.IsDBNull(7) ? null : reader.GetString(7),
                Environment: reader.IsDBNull(8) ? null : reader.GetString(8),
                HostName: reader.IsDBNull(9) ? null : reader.GetString(9),
                ResourceAttributes: Deserialize(reader.GetString(10)),
                Attributes: Deserialize(reader.GetString(11)),
                FirstSeen: reader.GetFieldValue<DateTimeOffset>(12),
                LastSeen: reader.GetFieldValue<DateTimeOffset>(13),
                Block: new TelemetryBlock((AlertBlockKind)reader.GetInt16(14), reader.GetString(15))));
        }

        return series;
    }

    /// <summary>Builds the statement that finds series. The plan tests explain it.</summary>
    /// <param name="query">Which series to find.</param>
    /// <returns>The command, without a connection, which the caller disposes.</returns>
    internal static NpgsqlCommand CreateFindCommand(MetricSeriesQuery query)
    {
        var command = new NpgsqlCommand();
        command.Parameters.AddWithValue(query.SeenSince);

        var sql = new StringBuilder($"SELECT {_seriesColumns} FROM storage.metric_series WHERE last_seen >= $1");

        if (query.Names is { Count: > 0 } names)
        {
            command.Parameters.AddWithValue(names.ToArray());
            sql.Append(CultureInfo.InvariantCulture, $" AND name = ANY(${command.Parameters.Count})");
        }

        AppendEquals(sql, command, "service_name", query.ServiceName);

        if (query.Environment is not null && query.OrNoEnvironment)
        {
            command.Parameters.AddWithValue(query.Environment);
            sql.Append(
                CultureInfo.InvariantCulture,
                $" AND (environment = ${command.Parameters.Count} OR environment IS NULL)");
        }
        else
        {
            AppendEquals(sql, command, "environment", query.Environment);
        }

        // The environments a person sees (ADR 0047): never a series without one.
        if (query.Environments is { } environments)
        {
            command.Parameters.AddWithValue(environments.ToArray());
            sql.Append(CultureInfo.InvariantCulture, $" AND environment = ANY(${command.Parameters.Count})");
        }

        // The blocks a person sees (ADR 0047), by the block each series identifies.
        BlockConditions.Append(sql, command, query.Blocks, "block_kind", "block_name");

        AppendEquals(sql, command, "host_name", query.HostName);

        if (!string.IsNullOrWhiteSpace(query.BlockNameContains))
        {
            command.Parameters.AddWithValue(EscapeLike(query.BlockNameContains.Trim()));
            sql.Append(
                CultureInfo.InvariantCulture,
                $" AND block_name ILIKE '%' || ${command.Parameters.Count} || '%' ESCAPE '\\'");
        }

        if (query.Block is { } block)
        {
            command.Parameters.AddWithValue((short)block.Kind);
            sql.Append(CultureInfo.InvariantCulture, $" AND block_kind = ${command.Parameters.Count}");
            AppendEquals(sql, command, "block_name", block.Name);
        }

        command.Parameters.AddWithValue(query.Limit);
        sql.Append(CultureInfo.InvariantCulture, $" ORDER BY name, id LIMIT ${command.Parameters.Count}");
        command.CommandText = sql.ToString();

        return command;
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<MetricBucket>> ReadBucketsAsync(
        IReadOnlyList<long> seriesIds,
        DateTimeOffset windowStart,
        DateTimeOffset windowEnd,
        TimeSpan bucketSize,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(seriesIds);

        if (seriesIds.Count == 0)
        {
            return [];
        }

        var (fiveMinutes, hours, unrolled) = await ReadRollupStateAsync(windowStart, windowEnd, cancellationToken);
        var segments = MetricReadPlan.Split(windowStart, windowEnd, bucketSize, fiveMinutes, hours, unrolled);

        if (segments.Count == 0)
        {
            return [];
        }

        await using var command = CreateReadCommand(dataSource, seriesIds, bucketSize, segments);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        // A bucket can take its rows from several levels, for example its first 40 minutes rolled up and the rest
        // from the points: the parts are added up and the latest last point wins.
        var parts = new Dictionary<(long Series, DateTimeOffset Start), Part>();

        while (await reader.ReadAsync(cancellationToken))
        {
            var part = ReadPart(reader);
            var key = (part.SeriesId, part.Start);

            parts[key] = parts.TryGetValue(key, out var earlier) ? earlier.Add(part) : part;
        }

        return parts.Values
            .OrderBy(part => part.SeriesId)
            .ThenBy(part => part.Start)
            .Select(part => part.ToBucket())
            .ToList();
    }

    /// <summary>
    /// Builds the one statement that reads a window, segment by segment, each grouped into the read's buckets. The plan
    /// tests explain it.
    /// </summary>
    /// <param name="dataSource">The PostgreSQL connection pool.</param>
    /// <param name="seriesIds">The series.</param>
    /// <param name="bucketSize">The bucket width; buckets are aligned to the start of the first segment.</param>
    /// <param name="segments">The parts of the window and their levels, from <see cref="MetricReadPlan"/>.</param>
    /// <returns>The command, which the caller disposes.</returns>
    internal static NpgsqlCommand CreateReadCommand(
        NpgsqlDataSource dataSource,
        IReadOnlyList<long> seriesIds,
        TimeSpan bucketSize,
        IReadOnlyList<MetricReadSegment> segments)
    {
        ArgumentNullException.ThrowIfNull(seriesIds);
        ArgumentNullException.ThrowIfNull(segments);

        var command = dataSource.CreateCommand();
        command.Parameters.AddWithValue(seriesIds.ToArray());
        command.Parameters.AddWithValue(bucketSize);
        command.Parameters.AddWithValue(segments[0].From);

        var sql = new StringBuilder();

        foreach (var segment in segments)
        {
            command.Parameters.AddWithValue(segment.From);
            command.Parameters.AddWithValue(segment.To);
            var to = command.Parameters.Count;

            if (sql.Length > 0)
            {
                sql.Append(" UNION ALL ");
            }

            sql.Append(SegmentSql(segment.Source, bucketSize, $"${to - 1}", $"${to}"));
        }

        command.CommandText = sql.ToString();

        return command;
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<MetricName>> ListNamesAsync(
        string? search,
        DateTimeOffset seenSince,
        IReadOnlyList<string>? environments,
        VisibleBlocks? blocks,
        CancellationToken cancellationToken)
    {
        var where = new StringBuilder();
        await using var command = dataSource.CreateCommand();
        command.Parameters.AddWithValue(seenSince);
        command.Parameters.AddWithValue(
            NpgsqlDbType.Text,
            string.IsNullOrWhiteSpace(search) ? DBNull.Value : EscapeLike(search.Trim()));
        command.Parameters.AddWithValue(
            NpgsqlDbType.Array | NpgsqlDbType.Text,
            (object?)environments?.ToArray() ?? DBNull.Value);
        BlockConditions.Append(where, command, blocks, "block_kind", "block_name");
        command.CommandText =
            $"""
            SELECT name, min(kind), min(unit), max(description), count(*),
                   (array_agg(DISTINCT coalesce(service_name, host_name))
                        FILTER (WHERE coalesce(service_name, host_name) IS NOT NULL))[1:5]
            FROM storage.metric_series
            WHERE last_seen >= $1 AND ($2::text IS NULL OR name ILIKE '%' || $2 || '%' ESCAPE '\')
              AND ($3::text[] IS NULL OR environment = ANY($3)){where}
            GROUP BY name
            ORDER BY name
            LIMIT 1000
            """;

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        var names = new List<MetricName>();

        while (await reader.ReadAsync(cancellationToken))
        {
            names.Add(new MetricName(
                reader.GetString(0),
                (MetricKind)reader.GetInt16(1),
                reader.GetString(2),
                reader.GetString(3),
                (int)reader.GetInt64(4),
                reader.IsDBNull(5) ? [] : reader.GetFieldValue<string[]>(5)));
        }

        return names;
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<MetricBlockSeen>> ListBlocksAsync(
        IReadOnlyList<AlertBlockKind> kinds,
        DateTimeOffset firstSeenBefore,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(kinds);

        if (kinds.Count == 0)
        {
            return [];
        }

        // A window of the past is read as it was then, once for every kind with that end (VEY-174); a window ending now
        // shares one read of every block (VEY-172).
        if (firstSeenBefore < clock.GetUtcNow() - _blocksNowSlack)
        {
            var then = await PastBlocksEndingAt(firstSeenBefore).GetAsync(
                shared => ReadBlocksAsync(_everyKind, firstSeenBefore, shared),
                cancellationToken);

            return [.. then.Where(block => kinds.Contains(block.Block.Kind))];
        }

        var every = await _recentBlocks.GetAsync(
            shared => ReadBlocksAsync(_everyKind, firstSeenBefore: null, shared),
            cancellationToken);

        return [.. every.Where(block => kinds.Contains(block.Block.Kind) && block.FirstSeen < firstSeenBefore)];
    }

    /// <summary>
    /// The shared answer for a window of the past that ends at <paramref name="end"/>: the one kept, when it is for the
    /// same end, or a new one in its place.
    /// </summary>
    /// <param name="end">The end of the window.</param>
    /// <returns>The shared answer.</returns>
    private RecentAnswer<IReadOnlyList<MetricBlockSeen>> PastBlocksEndingAt(DateTimeOffset end)
    {
        lock (_pastBlocksGate)
        {
            if (_pastBlocks is null || _pastBlocks.End != end)
            {
                _pastBlocks = new PastBlocks(
                    end,
                    new RecentAnswer<IReadOnlyList<MetricBlockSeen>>(clock, _blocksKeptFor));
            }

            return _pastBlocks.Answer;
        }
    }

    /// <summary>
    /// Reads the blocks of some kinds from the series.
    /// </summary>
    /// <param name="kinds">The kinds of block.</param>
    /// <param name="firstSeenBefore">Only series first seen before this time; null for every series.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>One entry per block, and per host for a container.</returns>
    private async Task<IReadOnlyList<MetricBlockSeen>> ReadBlocksAsync(
        IReadOnlyList<AlertBlockKind> kinds,
        DateTimeOffset? firstSeenBefore,
        CancellationToken cancellationToken)
    {
        await using var command = CreateBlocksCommand(kinds, firstSeenBefore);
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        command.Connection = connection;

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        var blocks = new List<MetricBlockSeen>();

        while (await reader.ReadAsync(cancellationToken))
        {
            blocks.Add(new MetricBlockSeen(
                Block: new TelemetryBlock((AlertBlockKind)reader.GetInt16(0), reader.GetString(1)),
                Environment: reader.IsDBNull(2) ? null : reader.GetString(2),
                Host: reader.IsDBNull(3) ? null : reader.GetString(3),
                Hosts: reader.GetFieldValue<string[]>(4),
                Instances: (int)reader.GetInt64(5),
                ResourceAttributes: Deserialize(reader.GetString(6)),
                FirstSeen: reader.GetFieldValue<DateTimeOffset>(7),
                LastSeen: reader.GetFieldValue<DateTimeOffset>(8)));
        }

        return blocks;
    }

    /// <summary>
    /// Builds the statement that lists the blocks of some kinds, grouped through the block index. The plan tests
    /// explain it.
    /// </summary>
    /// <remarks>
    /// A container is listed once per host, as its alerts and links tell them apart (ADR 0018). The resource attributes
    /// are those of the block's most recently seen series, such as its operating system or image.
    /// </remarks>
    /// <param name="kinds">The kinds of block.</param>
    /// <param name="firstSeenBefore">Only series first seen before this time; null for every series.</param>
    /// <returns>The command, without a connection, which the caller disposes.</returns>
    internal static NpgsqlCommand CreateBlocksCommand(
        IReadOnlyList<AlertBlockKind> kinds,
        DateTimeOffset? firstSeenBefore)
    {
        ArgumentNullException.ThrowIfNull(kinds);

        var command = new NpgsqlCommand(
            """
            SELECT block_kind, block_name, environment,
                   CASE WHEN block_kind = 4 THEN host_name END,
                   coalesce(array_agg(DISTINCT host_name) FILTER (WHERE host_name IS NOT NULL), '{}'),
                   count(DISTINCT coalesce(resource_attributes ->> 'service.instance.id', host_name)),
                   (array_agg(resource_attributes::text ORDER BY last_seen DESC, id DESC))[1],
                   min(first_seen), max(last_seen)
            FROM storage.metric_series
            WHERE block_kind = ANY($1) AND ($2::timestamptz IS NULL OR first_seen < $2)
            GROUP BY 1, 2, 3, 4
            ORDER BY 1, 2, 3, 4
            """);
        command.Parameters.AddWithValue(kinds.Select(kind => (short)kind).ToArray());
        command.Parameters.AddWithValue(NpgsqlDbType.TimestampTz, (object?)firstSeenBefore ?? DBNull.Value);

        return command;
    }

    /// <inheritdoc />
    public async Task<MetricStorageUsage> GetUsageAsync(DateTimeOffset now, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            SELECT (SELECT count(*) FROM storage.metric_series),
                   pg_total_relation_size('storage.metric_series')
                   + (SELECT coalesce(sum(pg_total_relation_size(relid)), 0)
                      FROM pg_partition_tree('storage.metric_point'))
            """);
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        await reader.ReadAsync(cancellationToken);

        var series = (int)reader.GetInt64(0);
        var bytes = (long)reader.GetDecimal(1);

        while (_written.TryPeek(out var oldest) && oldest.At < now - _rateWindow)
        {
            _written.TryDequeue(out _);
        }

        var recent = _written.Where(entry => entry.At <= now).Sum(entry => entry.Points);
        var settings = options.CurrentValue;

        return new MetricStorageUsage(
            series,
            settings.MaxMetricSeries,
            recent / _rateWindow.TotalSeconds,
            bytes,
            settings.MetricRetentionDays);
    }

    /// <summary>
    /// Forgets every cached series ID and the cached count. Retention calls it after deleting series, so the next
    /// point of such a series creates it again instead of pointing at a deleted ID, and the blocks are listed anew.
    /// </summary>
    public void ClearSeriesCache()
    {
        _known.Clear();
        _recentBlocks.Forget();

        lock (_pastBlocksGate)
        {
            _pastBlocks = null;
        }

        lock (_limitLock)
        {
            _seriesCount = null;
        }
    }

    private async Task ResolveSeriesAsync(
        NpgsqlConnection connection,
        IReadOnlyList<MetricPoint> points,
        byte[][] hashes,
        string[] keys,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        // The first point of each series not cached yet, in request order.
        var unknown = new Dictionary<string, int>(StringComparer.Ordinal);

        for (var index = 0; index < points.Count; index++)
        {
            if (!_known.ContainsKey(keys[index]))
            {
                unknown.TryAdd(keys[index], index);
            }
        }

        if (unknown.Count == 0)
        {
            return;
        }

        await using (var command = new NpgsqlCommand(
            "SELECT id, hash, last_seen FROM storage.metric_series WHERE hash = ANY($1)",
            connection))
        {
            command.Parameters.AddWithValue(unknown.Values.Select(index => hashes[index]).ToArray());

            await using var reader = await command.ExecuteReaderAsync(cancellationToken);

            while (await reader.ReadAsync(cancellationToken))
            {
                var key = Convert.ToHexString(reader.GetFieldValue<byte[]>(1));
                _known[key] = new CachedSeries(reader.GetInt64(0), reader.GetFieldValue<DateTimeOffset>(2));
                unknown.Remove(key);
            }
        }

        foreach (var (key, index) in unknown)
        {
            if (!await TryReserveSeriesAsync(connection, cancellationToken))
            {
                continue;
            }

            var id = await InsertSeriesAsync(connection, points[index], hashes[index], now, cancellationToken);
            _known[key] = new CachedSeries(id, now);

            // A new series may be a new block, which the lists show at once rather than when the shared read runs out.
            _recentBlocks.Forget();
        }
    }

    // Takes one place under the series limit; false when the limit is reached.
    private async Task<bool> TryReserveSeriesAsync(NpgsqlConnection connection, CancellationToken cancellationToken)
    {
        int? count;

        lock (_limitLock)
        {
            count = _seriesCount;
        }

        if (count is null)
        {
            await using var command = new NpgsqlCommand("SELECT count(*) FROM storage.metric_series", connection);
            count = (int)(long)(await command.ExecuteScalarAsync(cancellationToken))!;
        }

        lock (_limitLock)
        {
            _seriesCount ??= count;

            if (_seriesCount >= options.CurrentValue.MaxMetricSeries)
            {
                return false;
            }

            _seriesCount++;

            return true;
        }
    }

    private static async Task<long> InsertSeriesAsync(
        NpgsqlConnection connection,
        MetricPoint point,
        byte[] hash,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        // Another Veyra instance may have created it meanwhile; then its row is kept and its ID returned.
        await using var command = new NpgsqlCommand(
            """
            INSERT INTO storage.metric_series
                (hash, name, kind, unit, description, temporality, monotonic, service_name, environment, host_name,
                 resource_attributes, attributes, first_seen, last_seen, block_kind, block_name)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13, $14, $15)
            ON CONFLICT (hash) DO UPDATE SET last_seen = greatest(storage.metric_series.last_seen, EXCLUDED.last_seen)
            RETURNING id
            """,
            connection);
        command.Parameters.AddWithValue(hash);
        command.Parameters.AddWithValue(point.Name);
        command.Parameters.AddWithValue((short)point.Kind);
        command.Parameters.AddWithValue(point.Unit);
        command.Parameters.AddWithValue(point.Description);
        command.Parameters.AddWithValue((short)point.Temporality);
        command.Parameters.AddWithValue(point.Monotonic);
        command.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)point.ServiceName ?? DBNull.Value);
        command.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)point.Environment ?? DBNull.Value);
        command.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)point.HostName ?? DBNull.Value);
        command.Parameters.AddWithValue(NpgsqlDbType.Jsonb, JsonSerializer.Serialize(point.ResourceAttributes));
        command.Parameters.AddWithValue(NpgsqlDbType.Jsonb, JsonSerializer.Serialize(point.Attributes));
        command.Parameters.AddWithValue(now);

        // A point mapped from OTLP always knows its block; one built without it is filed as the migration filed the
        // series stored before blocks existed.
        var block = point.Block ?? (point.ServiceName is null && point.HostName is { } host
            ? new TelemetryBlock(AlertBlockKind.Host, host)
            : new TelemetryBlock(AlertBlockKind.Service, point.ServiceName ?? TelemetryBlock.UnknownService));
        command.Parameters.AddWithValue((short)block.Kind);
        command.Parameters.AddWithValue(block.Name);

        return (long)(await command.ExecuteScalarAsync(cancellationToken))!;
    }

    private async Task RefreshLastSeenAsync(
        NpgsqlConnection connection,
        string[] keys,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        var stale = new List<long>();

        foreach (var key in keys.Distinct(StringComparer.Ordinal))
        {
            if (_known.TryGetValue(key, out var series) && now - series.LastSeen >= _lastSeenRefresh)
            {
                stale.Add(series.Id);
                _known[key] = series with { LastSeen = now };
            }
        }

        if (stale.Count == 0)
        {
            return;
        }

        await using var command = new NpgsqlCommand(
            "UPDATE storage.metric_series SET last_seen = greatest(last_seen, $2) WHERE id = ANY($1)",
            connection);
        command.Parameters.AddWithValue(stale.ToArray());
        command.Parameters.AddWithValue(now);

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    private static async Task WritePointAsync(
        NpgsqlBinaryImporter writer,
        long seriesId,
        MetricPoint point,
        CancellationToken cancellationToken)
    {
        await writer.StartRowAsync(cancellationToken);
        await writer.WriteAsync(seriesId, NpgsqlDbType.Bigint, cancellationToken);
        await writer.WriteAsync(point.Timestamp, NpgsqlDbType.TimestampTz, cancellationToken);
        await WriteOrNullAsync(writer, point.StartTimestamp, NpgsqlDbType.TimestampTz, cancellationToken);
        await WriteOrNullAsync(writer, point.Value, NpgsqlDbType.Double, cancellationToken);

        var histogram = point.Histogram;
        await WriteOrNullAsync(writer, histogram?.Count, NpgsqlDbType.Bigint, cancellationToken);
        await WriteOrNullAsync(writer, histogram?.Sum, NpgsqlDbType.Double, cancellationToken);
        await WriteOrNullAsync(writer, histogram?.Min, NpgsqlDbType.Double, cancellationToken);
        await WriteOrNullAsync(writer, histogram?.Max, NpgsqlDbType.Double, cancellationToken);
        await WriteOrNullAsync(
            writer,
            histogram?.Bounds.ToArray(),
            NpgsqlDbType.Array | NpgsqlDbType.Double,
            cancellationToken);
        await WriteOrNullAsync(
            writer,
            histogram?.Counts.ToArray(),
            NpgsqlDbType.Array | NpgsqlDbType.Bigint,
            cancellationToken);
    }

    private static Task WriteOrNullAsync<T>(
        NpgsqlBinaryImporter writer,
        T? value,
        NpgsqlDbType type,
        CancellationToken cancellationToken) =>
        value is null ? writer.WriteNullAsync(cancellationToken) : writer.WriteAsync(value, type, cancellationToken);

    private void WarnAboutDropped(int dropped, SortedSet<string> names, DateTimeOffset now)
    {
        lock (_limitLock)
        {
            if (now - _lastDropWarning < _dropWarningInterval)
            {
                return;
            }

            _lastDropWarning = now;
        }

        LogDroppedAtLimit(dropped, options.CurrentValue.MaxMetricSeries, string.Join(", ", names.Take(5)));
    }

    private static void AppendEquals(StringBuilder sql, NpgsqlCommand command, string column, string? value)
    {
        if (value is null)
        {
            return;
        }

        command.Parameters.AddWithValue(value);
        sql.Append(CultureInfo.InvariantCulture, $" AND {column} = ${command.Parameters.Count}");
    }

    private static string EscapeLike(string text) =>
        text.Replace("\\", "\\\\", StringComparison.Ordinal)
            .Replace("%", "\\%", StringComparison.Ordinal)
            .Replace("_", "\\_", StringComparison.Ordinal);

    private static Dictionary<string, string> Deserialize(string json) =>
        JsonSerializer.Deserialize<Dictionary<string, string>>(json) ?? [];

    [LoggerMessage(
        Level = LogLevel.Warning,
        Message = "Dropped {Count} metric points of new series: the limit of {Limit} series is reached. "
            + "Metrics: {Names}")]
    private partial void LogDroppedAtLimit(int count, int limit, string names);

    private sealed record CachedSeries(long Id, DateTimeOffset LastSeen);

    /// <summary>The shared list of blocks for a window of the past, and the end of that window.</summary>
    /// <param name="End">The end of the window.</param>
    /// <param name="Answer">The shared answer.</param>
    private sealed record PastBlocks(DateTimeOffset End, RecentAnswer<IReadOnlyList<MetricBlockSeen>> Answer);

    /// <summary>
    /// One segment's rows: per series and bucket the number of points, the number and sum of their values, the bucket's
    /// last point.
    /// </summary>
    /// <remarks>
    /// Rollup rows of the bucket's own width are the buckets already and are read as they are, without sorting
    /// (ADR 0015). Otherwise each bucket's rows are summed and its last row kept with one window over them.
    /// </remarks>
    private static string SegmentSql(MetricReadSource source, TimeSpan bucketSize, string from, string to)
    {
        if (source == MetricReadSource.Points)
        {
            return string.Create(
                CultureInfo.InvariantCulture,
                $"""
                (SELECT DISTINCT ON (series_id, bin)
                        series_id, bin, count(*) OVER whole, count(value) OVER whole, sum(value) OVER whole,
                        timestamp, start_timestamp, value, count, sum, min, max, bounds, bucket_counts
                FROM (SELECT point.*, date_bin($2, timestamp, $3) AS bin
                      FROM storage.metric_point AS point
                      WHERE series_id = ANY($1) AND timestamp >= {from} AND timestamp < {to}) AS binned
                WINDOW whole AS (PARTITION BY series_id, bin)
                ORDER BY series_id, bin, timestamp DESC)
                """);
        }

        var (table, width) = source == MetricReadSource.Hours
            ? ("storage.metric_rollup_1h", TimeSpan.FromHours(1))
            : ("storage.metric_rollup_5m", TimeSpan.FromMinutes(5));
        const string last =
            "last_timestamp, last_start, last_value, last_count, last_sum, last_min, last_max, last_bounds, "
            + "last_bucket_counts";

        if (bucketSize == width)
        {
            return string.Create(
                CultureInfo.InvariantCulture,
                $"""
                (SELECT series_id, bucket, points::bigint, value_count::bigint, value_sum, {last}
                FROM {table}
                WHERE series_id = ANY($1) AND bucket >= {from} AND bucket < {to})
                """);
        }

        return string.Create(
            CultureInfo.InvariantCulture,
            $"""
            (SELECT DISTINCT ON (series_id, bin)
                    series_id, bin, sum(points) OVER whole, sum(value_count) OVER whole, sum(value_sum) OVER whole,
                    {last}
            FROM (SELECT rollup.*, date_bin($2, bucket, $3) AS bin
                  FROM {table} AS rollup
                  WHERE series_id = ANY($1) AND bucket >= {from} AND bucket < {to}) AS binned
            WINDOW whole AS (PARTITION BY series_id, bin)
            ORDER BY series_id, bin, last_timestamp DESC)
            """);
    }

    /// <summary>
    /// Takes a share lock on the rollup state for the batch's transaction and returns how far rollups go. The rollup
    /// job waits for the lock, so it never rolls up a bucket while a batch for it is being written.
    /// </summary>
    private static async Task<DateTimeOffset> LockRollupStateAsync(
        NpgsqlConnection connection,
        CancellationToken cancellationToken)
    {
        await using var command = new NpgsqlCommand(
            "SELECT five_minutes FROM storage.metric_rollup_state FOR SHARE",
            connection);

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        await reader.ReadAsync(cancellationToken);

        return reader.GetFieldValue<DateTimeOffset>(0);
    }

    /// <summary>Marks the hours that received points after they were rolled up, so they are rolled up again.</summary>
    private static async Task MarkLateHoursAsync(
        NpgsqlConnection connection,
        SortedSet<DateTimeOffset> hours,
        CancellationToken cancellationToken)
    {
        if (hours.Count == 0)
        {
            return;
        }

        // A new version on every mark tells the job whether a point arrived while it was rolling the hour up.
        await using var command = new NpgsqlCommand(
            """
            INSERT INTO storage.metric_rollup_dirty (hour, version)
            SELECT hour, nextval('storage.metric_rollup_dirty_version') FROM unnest($1::timestamptz[]) AS hour
            ON CONFLICT (hour) DO UPDATE SET version = excluded.version
            """,
            connection);
        command.Parameters.AddWithValue(hours.ToArray());

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    /// <summary>How far rollups go, and the times inside the window they do not cover yet.</summary>
    private async Task<(DateTimeOffset FiveMinutes, DateTimeOffset Hours, List<(DateTimeOffset, DateTimeOffset)>)>
        ReadRollupStateAsync(DateTimeOffset from, DateTimeOffset to, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            SELECT five_minutes, hours,
                   ARRAY(SELECT day FROM storage.metric_rollup_backfill WHERE day >= $1 AND day <= $2),
                   ARRAY(SELECT hour FROM storage.metric_rollup_dirty WHERE hour > $3 AND hour < $4)
            FROM storage.metric_rollup_state
            """);
        command.Parameters.AddWithValue(DateOnly.FromDateTime(from.UtcDateTime));
        command.Parameters.AddWithValue(DateOnly.FromDateTime(to.UtcDateTime));
        command.Parameters.AddWithValue(from - _hour);
        command.Parameters.AddWithValue(to);

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        await reader.ReadAsync(cancellationToken);

        var unrolled = reader.GetFieldValue<DateOnly[]>(2)
            .Select(day => new DateTimeOffset(day.ToDateTime(TimeOnly.MinValue), TimeSpan.Zero))
            .Select(day => (day, day.AddDays(1)))
            .Concat(reader.GetFieldValue<DateTimeOffset[]>(3).Select(hour => (hour, hour + _hour)))
            .ToList();

        return (reader.GetFieldValue<DateTimeOffset>(0), reader.GetFieldValue<DateTimeOffset>(1), unrolled);
    }

    private static Part ReadPart(NpgsqlDataReader reader)
    {
        HistogramValue? histogram = reader.IsDBNull(13)
            ? null
            : new HistogramValue(
                reader.IsDBNull(8) ? 0 : reader.GetInt64(8),
                reader.IsDBNull(9) ? null : reader.GetDouble(9),
                reader.IsDBNull(10) ? null : reader.GetDouble(10),
                reader.IsDBNull(11) ? null : reader.GetDouble(11),
                reader.IsDBNull(12) ? [] : reader.GetFieldValue<double[]>(12),
                reader.GetFieldValue<long[]>(13));

        return new Part(
            SeriesId: reader.GetInt64(0),
            Start: reader.GetFieldValue<DateTimeOffset>(1),
            Points: reader.GetInt64(2),
            ValueCount: reader.GetInt64(3),
            ValueSum: reader.IsDBNull(4) ? 0 : reader.GetDouble(4),
            LastTimestamp: reader.GetFieldValue<DateTimeOffset>(5),
            LastStart: reader.IsDBNull(6) ? null : reader.GetFieldValue<DateTimeOffset>(6),
            LastValue: reader.IsDBNull(7) ? null : reader.GetDouble(7),
            LastHistogram: histogram);
    }

    /// <summary>What one level gave for a series and bucket, before the levels are added up.</summary>
    private sealed record Part(
        long SeriesId,
        DateTimeOffset Start,
        long Points,
        long ValueCount,
        double ValueSum,
        DateTimeOffset LastTimestamp,
        DateTimeOffset? LastStart,
        double? LastValue,
        HistogramValue? LastHistogram)
    {
        public Part Add(Part other)
        {
            var latest = other.LastTimestamp > LastTimestamp ? other : this;

            return latest with
            {
                Points = Points + other.Points,
                ValueCount = ValueCount + other.ValueCount,
                ValueSum = ValueSum + other.ValueSum,
            };
        }

        public MetricBucket ToBucket() => new(
            SeriesId,
            Start,
            (int)Points,
            ValueCount == 0 ? null : ValueSum / ValueCount,
            ValueCount == 0 ? null : ValueSum,
            LastTimestamp,
            LastStart,
            LastValue,
            LastHistogram);
    }
}
