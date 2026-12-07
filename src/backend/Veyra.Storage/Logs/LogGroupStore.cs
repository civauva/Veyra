using System.Globalization;
using System.Text;
using Npgsql;
using Veyra.Core.LogQueries;
using Veyra.Core.Telemetry;
using Veyra.Storage.Schema;

namespace Veyra.Storage.Logs;

/// <summary>
/// Counts and measures log lines by fields (ADR 0060, section 8): from the counts when they keep the fields, over any
/// range, and otherwise from the lines, over at most a day.
/// </summary>
/// <remarks>
/// <para>
/// Service, environment, and level are columns of the log counts (ADR 0015), so a grouping by them alone reads those.
/// A host or a chosen property is in the group counts, with at most one of them per grouping, from when the counts
/// began or the property was chosen. A measure of a chosen number reads its hourly sketches, the lines at the window's
/// edges, and the buckets of an hour or more only.
/// </para>
/// <para>
/// One statement reads every segment of the window, picks the groups with the most lines, and sums the rest, so a
/// grouping returns at most 21 rows per bucket, times the number buckets of a measure.
/// </para>
/// </remarks>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
/// <param name="properties">
/// The chosen properties; without them only service, environment, level, and host count.
/// </param>
internal sealed class LogGroupStore(NpgsqlDataSource dataSource, ILogIndexedProperties? properties = null)
    : ILogGroups
{
    // Buckets are aligned to the clock, as LogCountPlan.Floor aligns them.
    private const string _epoch = "timestamptz '1970-01-01 00:00:00+00'";

    // The bucket of LogNumberSketch.BucketOf, for the numbers read from the lines.
    private const string _numberBucket =
        "CASE WHEN abs(v) < 5.421010862427522e-20 THEN 0 "
        + "ELSE (sign(v) * (floor(16 * log(2.0, abs(v)::numeric)) + 1025))::int END";

    private static readonly TimeSpan _hour = TimeSpan.FromHours(1);

    private DateTimeOffset? _started;

    /// <inheritdoc />
    public async Task<LogGroupSource?> SourceAsync(LogGroupRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        return (await PlanAsync(request, cancellationToken)).Source;
    }

    /// <inheritdoc />
    public async Task<LogGroupResult> GroupAsync(LogGroupRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        var plan = await PlanAsync(request, cancellationToken);

        if (plan.Source is not { } source)
        {
            throw new InvalidOperationException(
                "The grouping is counted from neither the counts nor the lines; check its source first.");
        }

        var query = LogStore.Planned(request.Query, properties);
        var (command, readsLines) = await CreateCommandAsync(request with { Query = query }, plan, cancellationToken);
        await using var owned = command;

        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        if (readsLines)
        {
            await LogCounts.WidenScanAsync(connection, transaction, cancellationToken);
        }

        if (query.Condition is not null)
        {
            await LogTimeouts.LimitAsync(connection, transaction, cancellationToken);
        }

        command.Connection = connection;
        command.Transaction = transaction;

        var rows = await LogTimeouts.GuardAsync(
            async () =>
            {
                await using var reader = await command.ExecuteReaderAsync(cancellationToken);
                var read = new List<Row>();

                while (await reader.ReadAsync(cancellationToken))
                {
                    read.Add(new Row(
                        reader.GetFieldValue<DateTimeOffset>(0),
                        reader.IsDBNull(1) ? null : reader.GetInt32(1),
                        reader.IsDBNull(2) ? null : reader.GetString(2),
                        reader.IsDBNull(3) ? null : reader.GetString(3),
                        reader.GetInt64(4),
                        reader.IsDBNull(5) ? null : reader.GetInt32(5),
                        reader.IsDBNull(6) ? 0 : reader.GetDouble(6),
                        reader.IsDBNull(7) ? 0 : reader.GetDouble(7),
                        reader.IsDBNull(8) ? 0 : reader.GetDouble(8),
                        reader.GetBoolean(9)));
                }

                return read;
            },
            cancellationToken);

        return Assemble(request, source, rows);
    }

    /// <summary>Builds the statement of a grouping as <see cref="GroupAsync"/> runs it.</summary>
    /// <param name="request">The grouping, its query planned.</param>
    /// <param name="plan">Where it is read, from <see cref="PlanAsync"/>.</param>
    /// <param name="cancellationToken">Cancels the reads of the words.</param>
    /// <returns>The command, which the caller disposes, and whether it reads lines.</returns>
    internal async Task<(NpgsqlCommand Command, bool ReadsLines)> CreateCommandAsync(
        LogGroupRequest request,
        LogGroupPlan plan,
        CancellationToken cancellationToken)
    {
        var query = request.Query;
        var conditionWords = await LogConditionWords.SplitAsync(dataSource, query, cancellationToken);
        IReadOnlyList<string>? words = null;
        IReadOnlyCollection<DateOnly> unindexed = [];

        if (!string.IsNullOrWhiteSpace(query.Text))
        {
            words = await LogWords.SplitAsync(dataSource, query.Text, cancellationToken);
            unindexed = await LogWords.UnindexedDaysAsync(dataSource, query.From, query.To, cancellationToken);
        }

        var segments = await SegmentsAsync(plan, query, request.BucketSize, cancellationToken);

        if (words is not null)
        {
            segments = LogCountPlan.SplitUnindexed(segments, unindexed);
        }

        return (
            CreateCommand(request, plan, segments, words, conditionWords),
            segments.Any(segment => segment.Source is LogCountSource.Records or LogCountSource.UnindexedRecords));
    }

    /// <summary>Builds the one statement that groups a window, segment by segment. The plan tests explain it.</summary>
    /// <param name="request">The grouping, its query planned.</param>
    /// <param name="plan">Where each segment is read.</param>
    /// <param name="segments">The window's segments.</param>
    /// <param name="words">The words of the query's text, when it has text.</param>
    /// <param name="conditionWords">The words of the query's condition, when it has text terms.</param>
    /// <returns>The command, which the caller disposes.</returns>
    internal static NpgsqlCommand CreateCommand(
        LogGroupRequest request,
        LogGroupPlan plan,
        IReadOnlyList<LogCountSegment> segments,
        IReadOnlyList<string>? words,
        LogConditionWords? conditionWords)
    {
        var command = new NpgsqlCommand();
        var sql = new StringBuilder("WITH rows AS MATERIALIZED (");

        command.Parameters.AddWithValue(request.BucketSize);

        for (var index = 0; index < segments.Count; index++)
        {
            if (index > 0)
            {
                sql.Append(" UNION ALL ");
            }

            var segment = segments[index];

            if (segment.Source is LogCountSource.Records or LogCountSource.UnindexedRecords)
            {
                var byHour = words is not null && segment.Source == LogCountSource.Records
                    ? ((IReadOnlyList<string>, DateTimeOffset, DateTimeOffset)?)(words, segment.From, segment.To)
                    : null;
                AppendRecords(sql, command, request, segment, byHour, conditionWords?.Within(segment.From, segment.To));
            }
            else
            {
                AppendCounts(sql, command, request, plan, segment);
            }
        }

        command.Parameters.AddWithValue(LogGroupRequest.MaxGroups);
        var most = command.Parameters.Count;

        // The groups with the most lines; "other" values are never one. NULL is a value: lines without an environment.
        sql.Append(
            CultureInfo.InvariantCulture,
            $"""
            ),
            top AS (
                SELECT g1, g2, row_number() OVER (ORDER BY records DESC, g1 NULLS LAST, g2 NULLS LAST)::int AS place
                FROM (SELECT g1, g2, sum(records) AS records FROM rows WHERE NOT other GROUP BY g1, g2) AS totals
                ORDER BY place
                LIMIT ${most})
            SELECT rows.bucket, top.place, top.g1, top.g2, sum(rows.records)::bigint, rows.nb,
                   sum(rows.total), min(rows.least), max(rows.most), bool_or(rows.other)
            FROM rows
            LEFT JOIN top
                ON NOT rows.other AND rows.g1 IS NOT DISTINCT FROM top.g1 AND rows.g2 IS NOT DISTINCT FROM top.g2
            GROUP BY rows.bucket, top.place, top.g1, top.g2, rows.nb
            """);

        command.CommandText = sql.ToString();

        return command;
    }

    /// <summary>Decides where a grouping is read and from when the counts cover it.</summary>
    /// <param name="request">The grouping.</param>
    /// <param name="cancellationToken">Cancels the read of when the counts began.</param>
    /// <returns>The plan.</returns>
    internal async Task<LogGroupPlan> PlanAsync(LogGroupRequest request, CancellationToken cancellationToken)
    {
        var query = request.Query;
        var fields = request.Stage.GroupBy;
        var measure = request.Stage.Measure;
        var columns = fields.All(field => IsColumn(field.Field));
        var valued = fields.Where(field => !IsColumn(field.Field)).ToList();
        var chosen = properties?.Chosen ?? [];
        var kind = LogGroupCountKind.None;
        DateTimeOffset? since = null;

        if (LogCounts.IsCountable(query))
        {
            if (measure is null && columns)
            {
                kind = LogGroupCountKind.Columns;
                since = DateTimeOffset.MinValue;
            }
            else if (measure is null && valued is [{ Field: LogQueryField.Host or LogQueryField.Type }])
            {
                kind = LogGroupCountKind.Values;
                since = await StartedAsync(cancellationToken);
            }
            else if (measure is null
                && valued is [{ Field: LogQueryField.Attribute } property]
                && Chosen(chosen, property.Name) is { } counted)
            {
                kind = LogGroupCountKind.Values;
                since = Max(await StartedAsync(cancellationToken), counted.Since);
            }
            else if (measure is not null
                && columns
                && TimeBins.IsMultiple(request.BucketSize, _hour)
                && Chosen(chosen, measure.Field.Name) is { Kind: LogPropertyKind.Number } number)
            {
                kind = LogGroupCountKind.Numbers;
                since = Max(await StartedAsync(cancellationToken), number.Since);
            }
        }

        // Counted from the first whole hour after they began, so no hour is counted in part.
        if (since is { } start
            && query.From >= (start == DateTimeOffset.MinValue ? start : TimeBins.Ceiling(start, _hour)))
        {
            return new LogGroupPlan(LogGroupSource.Counts, kind);
        }

        return query.To - query.From <= LogGroupRequest.MaxRecordsWindow
            ? new LogGroupPlan(LogGroupSource.Records, LogGroupCountKind.None)
            : new LogGroupPlan(null, LogGroupCountKind.None);
    }

    private static bool IsColumn(LogQueryField field) =>
        field is LogQueryField.Service or LogQueryField.Environment or LogQueryField.Level;

    private static LogChosenProperty? Chosen(IReadOnlyList<LogChosenProperty> chosen, string name) =>
        chosen.FirstOrDefault(property => string.Equals(property.Name, name, StringComparison.Ordinal));

    private static DateTimeOffset Max(DateTimeOffset first, DateTimeOffset second) => first > second ? first : second;

    /// <summary>Appends a segment read from the lines.</summary>
    private static void AppendRecords(
        StringBuilder sql,
        NpgsqlCommand command,
        LogGroupRequest request,
        LogCountSegment segment,
        (IReadOnlyList<string> Words, DateTimeOffset From, DateTimeOffset To)? byHour,
        LogConditionWords? conditionWords)
    {
        var fields = request.Stage.GroupBy;
        var present = new StringBuilder();
        var g1 = fields.Count > 0 ? RecordValue(command, fields[0], present) : "NULL::text";
        var g2 = fields.Count > 1 ? RecordValue(command, fields[1], present) : "NULL::text";
        var numbers = string.Empty;
        var measured = "NULL::int AS nb, NULL::float8 AS total, NULL::float8 AS least, NULL::float8 AS most";

        if (request.Stage.Measure is { } measure)
        {
            command.Parameters.AddWithValue(measure.Field.Name);
            numbers = $" CROSS JOIN LATERAL (SELECT storage.as_number(attributes->>${command.Parameters.Count}) AS v) "
                + "AS number";
            measured = $"{_numberBucket} AS nb, sum(v) AS total, min(v) AS least, max(v) AS most";
            present.Append(" AND v IS NOT NULL");
        }

        command.Parameters.AddWithValue(segment.From);
        command.Parameters.AddWithValue(segment.To);
        var to = command.Parameters.Count;

        sql.Append(
            CultureInfo.InvariantCulture,
            $"""
            (SELECT date_bin($1, timestamp, {_epoch}) AS bucket, {g1} AS g1, {g2} AS g2, false AS other,
                    count(*)::bigint AS records, {measured}
            FROM storage.log_record{numbers}
            WHERE timestamp >= ${to - 1} AND timestamp < ${to}{present}
            """);
        LogStore.AppendFilters(sql, command, request.Query, includeServices: true, byHour, conditionWords);
        sql.Append(" GROUP BY 1, 2, 3, 4, 6)");
    }

    /// <summary>The value of a field on a line; a host or a property must be on the line to be counted.</summary>
    private static string RecordValue(NpgsqlCommand command, LogQueryStageField field, StringBuilder present)
    {
        switch (field.Field)
        {
            case LogQueryField.Service:
                return "service_name";
            case LogQueryField.Environment:
                return "environment";
            case LogQueryField.Level:
                return "severity::text";
            case LogQueryField.Host:
                present.Append(" AND host_name IS NOT NULL");

                return $"left(host_name, {LogGroupCounts.LongestValue})";
            case LogQueryField.Type:
                present.Append(" AND event_type IS NOT NULL");

                return "event_type::text";
            case LogQueryField.Text:
                return $"left(body, {LogGroupCounts.LongestValue})";
            default:
                command.Parameters.AddWithValue(field.Name);
                var name = command.Parameters.Count;
                present.Append(CultureInfo.InvariantCulture, $" AND attributes->>${name} IS NOT NULL");

                return $"left(attributes->>${name}, {LogGroupCounts.LongestValue})";
        }
    }

    /// <summary>Appends a segment read from the counts.</summary>
    private static void AppendCounts(
        StringBuilder sql,
        NpgsqlCommand command,
        LogGroupRequest request,
        LogGroupPlan plan,
        LogCountSegment segment)
    {
        var fields = request.Stage.GroupBy;
        var minutes = segment.Source == LogCountSource.Minutes;
        var time = minutes ? "minute" : "hour";
        var g1 = fields.Count > 0 ? CountValue(fields[0]) : "NULL::text";
        var g2 = fields.Count > 1 ? CountValue(fields[1]) : "NULL::text";
        var (table, other, measured, grouped) = plan.Kind switch
        {
            LogGroupCountKind.Values => (
                minutes ? "storage.log_group_count_minute" : "storage.log_group_count_hour",
                "value IS NULL",
                "NULL::int AS nb, NULL::float8 AS total, NULL::float8 AS least, NULL::float8 AS most",
                "1, 2, 3, 4"),
            LogGroupCountKind.Numbers => (
                "storage.log_number_hour",
                "false",
                "bucket AS nb, sum(total) AS total, min(least) AS least, max(most) AS most",
                "1, 2, 3, 4, 6"),
            _ => (
                minutes ? "storage.log_count_minute" : "storage.log_count_hour",
                "false",
                "NULL::int AS nb, NULL::float8 AS total, NULL::float8 AS least, NULL::float8 AS most",
                "1, 2, 3, 4"),
        };

        command.Parameters.AddWithValue(segment.From);
        command.Parameters.AddWithValue(segment.To);
        var to = command.Parameters.Count;

        sql.Append(
            CultureInfo.InvariantCulture,
            $"""
            (SELECT date_bin($1, {time}, {_epoch}) AS bucket, {g1} AS g1, {g2} AS g2, {other} AS other,
                    sum(records)::bigint AS records, {measured}
            FROM {table}
            WHERE {time} >= ${to - 1} AND {time} < ${to}
            """);

        if (plan.Kind == LogGroupCountKind.Values)
        {
            var valued = fields.Single(field => !IsColumn(field.Field));
            command.Parameters.AddWithValue(valued.Field switch
            {
                LogQueryField.Host => LogGroupCounts.HostDimension,
                LogQueryField.Type => LogGroupCounts.TypeDimension,
                _ => LogGroupCounts.PropertyDimension,
            });
            command.Parameters.AddWithValue(valued.Field == LogQueryField.Attribute ? valued.Name : string.Empty);
            sql.Append(
                CultureInfo.InvariantCulture,
                $" AND dimension = ${command.Parameters.Count - 1} AND name = ${command.Parameters.Count}");
        }
        else if (plan.Kind == LogGroupCountKind.Numbers)
        {
            command.Parameters.AddWithValue(request.Stage.Measure!.Field.Name);
            sql.Append(CultureInfo.InvariantCulture, $" AND name = ${command.Parameters.Count}");
        }

        AppendServices(sql, command, request.Query);
        LogCounts.AppendCountFilters(sql, command, request.Query);
        sql.Append(CultureInfo.InvariantCulture, $" GROUP BY {grouped})");
    }

    /// <summary>
    /// The value of a field in a table of counts: its column, or the counted value of a host or property.
    /// </summary>
    private static string CountValue(LogQueryStageField field) => field.Field switch
    {
        LogQueryField.Service => "service_name",
        LogQueryField.Environment => "environment",
        LogQueryField.Level => "severity::text",
        _ => "value",
    };

    internal static void AppendServices(StringBuilder sql, NpgsqlCommand command, LogQuery query)
    {
        if (query.Services is { Count: > 0 } services)
        {
            command.Parameters.AddWithValue(services.ToArray());
            sql.Append(CultureInfo.InvariantCulture, $" AND service_name = ANY(${command.Parameters.Count})");
        }

        if (query.ExcludedServices is { Count: > 0 } excluded)
        {
            command.Parameters.AddWithValue(excluded.ToArray());
            sql.Append(CultureInfo.InvariantCulture, $" AND service_name <> ALL(${command.Parameters.Count})");
        }
    }

    /// <summary>Turns the statement's rows into groups, the rest, and the chart's buckets.</summary>
    private static LogGroupResult Assemble(LogGroupRequest request, LogGroupSource source, List<Row> rows)
    {
        var query = request.Query;
        var size = request.BucketSize;
        var starts = LogCountPlan.BucketStarts(query.From, query.To, size);
        var fields = request.Stage.GroupBy;
        var measure = request.Stage.Measure;
        var places = rows
            .Where(row => row.Place is not null)
            .GroupBy(row => row.Place!.Value)
            .OrderBy(group => group.Key)
            .Select(group => group.ToList())
            .ToList();
        var rest = rows.Where(row => row.Place is null).ToList();

        int BucketOf(Row row) =>
            (int)Math.Clamp(LogCountPlan.BucketOf(row.Bucket, query.From, size), 0, starts.Count - 1);

        LogNumberSummary? Measure(IEnumerable<Row> measured) =>
            measure is null
                ? null
                : LogNumberSketch.Summarize(measured
                    .Where(row => row.Number is not null)
                    .Select(row => new LogNumberBucket(
                        row.Number!.Value,
                        row.Records,
                        row.Total,
                        row.Least,
                        row.Most)));

        var groups = places
            .Select(place => new LogGroup(
                fields.Select((field, index) => Named(field, index == 0 ? place[0].First : place[0].Second)).ToList(),
                place.Sum(row => row.Records),
                Measure(place)))
            .ToList();

        var buckets = starts
            .Select((start, index) => new LogGroupBucket(
                start,
                places.Select(place => place.Where(row => BucketOf(row) == index).Sum(row => row.Records)).ToList(),
                rest.Where(row => BucketOf(row) == index).Sum(row => row.Records),
                measure is null
                    ? null
                    : places
                        .Select(place => Measure(place.Where(row => BucketOf(row) == index)) is { Count: > 0 } summary
                            ? summary.Of(measure.Kind)
                            : (double?)null)
                        .ToList()))
            .ToList();

        var restLines = rest.Sum(row => row.Records);

        return new LogGroupResult(
            source,
            size,
            groups,
            restLines > 0 ? new LogGroup([], restLines, Measure(rest)) : null,
            buckets,
            rows.Sum(row => row.Records),
            rest.Any(row => row.Other));
    }

    /// <summary>A value as the screens show it: a level by its name.</summary>
    private static string? Named(LogQueryStageField field, string? value) =>
        field.Field == LogQueryField.Level
        && value is not null
        && short.TryParse(value, NumberStyles.Integer, CultureInfo.InvariantCulture, out var severity)
            ? ((LogSeverity)severity).ToString()
            : value;

    /// <summary>The window's segments: the counts where the plan reads them, the lines elsewhere.</summary>
    private async Task<IReadOnlyList<LogCountSegment>> SegmentsAsync(
        LogGroupPlan plan,
        LogQuery query,
        TimeSpan bucketSize,
        CancellationToken cancellationToken)
    {
        if (plan.Source == LogGroupSource.Records)
        {
            return [new LogCountSegment(query.From, query.To, LogCountSource.Records)];
        }

        switch (plan.Kind)
        {
            case LogGroupCountKind.Columns:
                var uncounted = await LogCounts.UncountedDaysAsync(dataSource, query, cancellationToken);

                return LogCountPlan.Split(query.From, query.To, bucketSize, countable: true, uncounted);
            case LogGroupCountKind.Numbers:
                // Numbers are kept per hour only: the parts of hours at the edges are read from the lines.
                var firstHour = TimeBins.Ceiling(query.From, _hour);
                var lastHour = TimeBins.Floor(query.To, _hour);

                if (firstHour >= lastHour)
                {
                    return [new LogCountSegment(query.From, query.To, LogCountSource.Records)];
                }

                return new[]
                    {
                        new LogCountSegment(query.From, firstHour, LogCountSource.Records),
                        new LogCountSegment(firstHour, lastHour, LogCountSource.Hours),
                        new LogCountSegment(lastHour, query.To, LogCountSource.Records),
                    }
                    .Where(segment => segment.From < segment.To)
                    .ToList();
            default:
                return LogCountPlan.Split(query.From, query.To, bucketSize, countable: true, []);
        }
    }

    /// <summary>When the group counts began, read once.</summary>
    private async Task<DateTimeOffset> StartedAsync(CancellationToken cancellationToken)
    {
        if (_started is { } started)
        {
            return started;
        }

        await using var command = dataSource.CreateCommand(
            "SELECT coalesce(min(started), now()) FROM storage.log_group_counts_started");
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        await reader.ReadAsync(cancellationToken);
        started = reader.GetFieldValue<DateTimeOffset>(0);
        _started = started;

        return started;
    }

    /// <summary>
    /// One row of the statement: a bucket's lines of one group, or of the rest, in one number bucket.
    /// </summary>
    private sealed record Row(
        DateTimeOffset Bucket,
        int? Place,
        string? First,
        string? Second,
        long Records,
        int? Number,
        double Total,
        double Least,
        double Most,
        bool Other);
}
