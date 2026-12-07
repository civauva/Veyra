using System.Globalization;
using System.Text.RegularExpressions;
using Npgsql;
using NpgsqlTypes;
using Veyra.Core.LogQueries;
using Veyra.Core.Telemetry;
using Veyra.Storage.Schema;

namespace Veyra.Storage.Logs;

/// <summary>
/// Adds a batch to the group counts (ADR 0060, section 8): lines per minute and hour by host and by each value of the
/// chosen properties, and the numbers of chosen number properties per hour in the buckets of
/// <see cref="LogNumberSketch"/>.
/// </summary>
/// <remarks>
/// A batch adds one row per minute or hour, block, severity, and value, so the cost grows with the values a batch
/// holds, not its lines. Values are capped per hour by <see cref="LogGroupValues"/>.
/// </remarks>
internal static partial class LogGroupCounts
{
    /// <summary>The dimension of the host's counts.</summary>
    public const short HostDimension = 1;

    /// <summary>The dimension of the event type (ADR 0060, section 6); the value is the type in decimal.</summary>
    public const short TypeDimension = 2;

    /// <summary>The dimension of a property's counts.</summary>
    public const short PropertyDimension = 3;

    /// <summary>The longest value counted; a longer one is counted by its beginning.</summary>
    public const int LongestValue = 256;

    // The rows go in the unique key's order, so two writers lock the same rows in the same order and never deadlock.
    private const string _upsertMinuteGroups =
        """
        INSERT INTO storage.log_group_count_minute AS count
            (minute, environment, service_name, severity, block_kind, dimension, name, value, records)
        SELECT * FROM unnest(
            $1::timestamptz[], $2::text[], $3::text[], $4::smallint[], $5::smallint[], $6::smallint[], $7::text[],
            $8::text[], $9::bigint[])
        ON CONFLICT (minute, service_name, severity, environment, block_kind, dimension, name, value)
            DO UPDATE SET records = count.records + excluded.records
        """;

    private const string _upsertHourGroups =
        """
        INSERT INTO storage.log_group_count_hour AS count
            (hour, environment, service_name, severity, block_kind, dimension, name, value, records)
        SELECT * FROM unnest(
            $1::timestamptz[], $2::text[], $3::text[], $4::smallint[], $5::smallint[], $6::smallint[], $7::text[],
            $8::text[], $9::bigint[])
        ON CONFLICT (hour, service_name, severity, environment, block_kind, dimension, name, value)
            DO UPDATE SET records = count.records + excluded.records
        """;

    private const string _upsertNumbers =
        """
        INSERT INTO storage.log_number_hour AS number
            (hour, environment, service_name, severity, block_kind, name, bucket, records, total, least, most)
        SELECT * FROM unnest(
            $1::timestamptz[], $2::text[], $3::text[], $4::smallint[], $5::smallint[], $6::text[], $7::integer[],
            $8::bigint[], $9::double precision[], $10::double precision[], $11::double precision[])
        ON CONFLICT (hour, service_name, severity, environment, block_kind, name, bucket) DO UPDATE SET
            records = number.records + excluded.records,
            total = number.total + excluded.total,
            least = least(number.least, excluded.least),
            most = greatest(number.most, excluded.most)
        """;

    /// <summary>Adds a batch's groups and numbers, in the transaction that stores it.</summary>
    /// <param name="connection">The connection that wrote the batch, inside its open transaction.</param>
    /// <param name="records">The batch.</param>
    /// <param name="chosen">The chosen properties; with none, only the hosts are counted.</param>
    /// <param name="values">The values each hour keeps.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>A task that completes when the batch is counted.</returns>
    public static async Task AddAsync(
        NpgsqlConnection connection,
        IReadOnlyList<LogRecord> records,
        IReadOnlyList<LogChosenProperty> chosen,
        LogGroupValues values,
        CancellationToken cancellationToken)
    {
        var seen = new List<(LogRecord Record, LogGroupKey Key, string Value)>();
        var numbers = new Dictionary<NumberKey, NumberRow>();

        foreach (var record in records)
        {
            var hour = TimeBins.Floor(record.Timestamp, TimeSpan.FromHours(1));

            if (record.HostName is { } host)
            {
                seen.Add((record, Key(record, hour, HostDimension, string.Empty), Shortened(host)));
            }

            if (record.Template is { } template)
            {
                seen.Add((
                    record,
                    Key(record, hour, TypeDimension, string.Empty),
                    template.Type.ToString(CultureInfo.InvariantCulture)));
            }

            foreach (var property in chosen)
            {
                if (!record.Attributes.TryGetValue(property.Name, out var value))
                {
                    continue;
                }

                seen.Add((record, Key(record, hour, PropertyDimension, property.Name), Shortened(value)));

                if (property.Kind == LogPropertyKind.Number && AsNumber(value) is { } number)
                {
                    AddNumber(numbers, record, hour, property.Name, number);
                }
            }
        }

        if (seen.Count > 0)
        {
            var admitted = await values.AdmitAsync(
                connection,
                [.. seen.Select(item => (item.Key, item.Value)).Distinct()],
                cancellationToken);
            var counted = seen
                .Select(item => (item.Record, item.Key, Value: admitted[(item.Key, item.Value)]))
                .ToList();

            await UpsertGroupsAsync(connection, _upsertMinuteGroups, counted, true, cancellationToken);
            await UpsertGroupsAsync(connection, _upsertHourGroups, counted, false, cancellationToken);
        }

        if (numbers.Count > 0)
        {
            await UpsertNumbersAsync(connection, numbers, cancellationToken);
        }
    }

    /// <summary>A value as a number, as <c>storage.as_number</c> reads it, so the counts and the lines agree.</summary>
    /// <param name="value">The attribute's text.</param>
    /// <returns>The number, or <see langword="null"/> when the text is not one.</returns>
    internal static double? AsNumber(string value) =>
        value.Length <= 32
        && NumberText().IsMatch(value)
        && double.TryParse(value, NumberStyles.Float, CultureInfo.InvariantCulture, out var number)
        && double.IsFinite(number)
            ? number
            : null;

    [GeneratedRegex(@"^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)([eE][+-]?[0-9]{1,2})?$", RegexOptions.CultureInvariant)]
    private static partial Regex NumberText();

    private static LogGroupKey Key(LogRecord record, DateTimeOffset hour, short dimension, string name) =>
        new(hour, record.Environment, record.ServiceName, dimension, name);

    private static string Shortened(string value) => value.Length > LongestValue ? value[..LongestValue] : value;

    private static void AddNumber(
        Dictionary<NumberKey, NumberRow> numbers,
        LogRecord record,
        DateTimeOffset hour,
        string name,
        double number)
    {
        var key = new NumberKey(
            hour,
            record.Environment,
            record.ServiceName,
            (short)record.Severity,
            (short)record.BlockKind,
            name,
            LogNumberSketch.BucketOf(number));

        if (!numbers.TryGetValue(key, out var row))
        {
            row = new NumberRow { Least = number, Most = number };
            numbers[key] = row;
        }

        row.Records++;
        row.Total += number;
        row.Least = Math.Min(row.Least, number);
        row.Most = Math.Max(row.Most, number);
    }

    private static async Task UpsertGroupsAsync(
        NpgsqlConnection connection,
        string sql,
        IReadOnlyList<(LogRecord Record, LogGroupKey Key, string? Value)> counted,
        bool perMinute,
        CancellationToken cancellationToken)
    {
        var rows = counted
            .GroupBy(item => new GroupKey(
                perMinute ? TimeBins.Floor(item.Record.Timestamp, TimeSpan.FromMinutes(1)) : item.Key.Hour,
                item.Key.Environment,
                item.Key.ServiceName,
                (short)item.Record.Severity,
                (short)item.Record.BlockKind,
                item.Key.Dimension,
                item.Key.Name,
                item.Value))
            .Select(group => (group.Key, Records: (long)group.Count()))
            .OrderBy(row => row.Key.Time)
            .ThenBy(row => row.Key.ServiceName, StringComparer.Ordinal)
            .ThenBy(row => row.Key.Severity)
            .ThenBy(row => row.Key.Environment, StringComparer.Ordinal)
            .ThenBy(row => row.Key.BlockKind)
            .ThenBy(row => row.Key.Dimension)
            .ThenBy(row => row.Key.Name, StringComparer.Ordinal)
            .ThenBy(row => row.Key.Value, StringComparer.Ordinal)
            .ToList();

        await using var command = new NpgsqlCommand(sql, connection);
        command.Parameters.AddWithValue(rows.Select(row => row.Key.Time).ToArray());
        command.Parameters.Add(TextArray(rows.Select(row => row.Key.Environment)));
        command.Parameters.AddWithValue(rows.Select(row => row.Key.ServiceName).ToArray());
        command.Parameters.AddWithValue(rows.Select(row => row.Key.Severity).ToArray());
        command.Parameters.AddWithValue(rows.Select(row => row.Key.BlockKind).ToArray());
        command.Parameters.AddWithValue(rows.Select(row => row.Key.Dimension).ToArray());
        command.Parameters.AddWithValue(rows.Select(row => row.Key.Name).ToArray());
        command.Parameters.Add(TextArray(rows.Select(row => row.Key.Value)));
        command.Parameters.AddWithValue(rows.Select(row => row.Records).ToArray());

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    private static async Task UpsertNumbersAsync(
        NpgsqlConnection connection,
        Dictionary<NumberKey, NumberRow> numbers,
        CancellationToken cancellationToken)
    {
        var rows = numbers
            .OrderBy(row => row.Key.Hour)
            .ThenBy(row => row.Key.ServiceName, StringComparer.Ordinal)
            .ThenBy(row => row.Key.Severity)
            .ThenBy(row => row.Key.Environment, StringComparer.Ordinal)
            .ThenBy(row => row.Key.BlockKind)
            .ThenBy(row => row.Key.Name, StringComparer.Ordinal)
            .ThenBy(row => row.Key.Bucket)
            .ToList();

        await using var command = new NpgsqlCommand(_upsertNumbers, connection);
        command.Parameters.AddWithValue(rows.Select(row => row.Key.Hour).ToArray());
        command.Parameters.Add(TextArray(rows.Select(row => row.Key.Environment)));
        command.Parameters.AddWithValue(rows.Select(row => row.Key.ServiceName).ToArray());
        command.Parameters.AddWithValue(rows.Select(row => row.Key.Severity).ToArray());
        command.Parameters.AddWithValue(rows.Select(row => row.Key.BlockKind).ToArray());
        command.Parameters.AddWithValue(rows.Select(row => row.Key.Name).ToArray());
        command.Parameters.AddWithValue(rows.Select(row => row.Key.Bucket).ToArray());
        command.Parameters.AddWithValue(rows.Select(row => row.Value.Records).ToArray());
        command.Parameters.AddWithValue(rows.Select(row => row.Value.Total).ToArray());
        command.Parameters.AddWithValue(rows.Select(row => row.Value.Least).ToArray());
        command.Parameters.AddWithValue(rows.Select(row => row.Value.Most).ToArray());

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    // Nullable text needs its type named: an array with nulls only cannot be inferred.
    private static NpgsqlParameter TextArray(IEnumerable<string?> values) => new()
    {
        NpgsqlDbType = NpgsqlDbType.Array | NpgsqlDbType.Text,
        Value = values.ToArray(),
    };

    private sealed record GroupKey(
        DateTimeOffset Time,
        string? Environment,
        string ServiceName,
        short Severity,
        short BlockKind,
        short Dimension,
        string Name,
        string? Value);

    private sealed record NumberKey(
        DateTimeOffset Hour,
        string? Environment,
        string ServiceName,
        short Severity,
        short BlockKind,
        string Name,
        int Bucket);

    private sealed class NumberRow
    {
        public long Records { get; set; }

        public double Total { get; set; }

        public double Least { get; set; }

        public double Most { get; set; }
    }
}
