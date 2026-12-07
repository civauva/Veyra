using System.Globalization;
using System.Text;
using Microsoft.Extensions.Logging;
using Npgsql;
using Veyra.Core.LogKeeping;
using Veyra.Core.LogQueries;

namespace Veyra.Storage.Logs;

/// <summary>
/// Copies the lines of a day that match a keep rule into <c>storage.log_record_kept</c> before the day is dropped
/// (ADR 0060 section 7), with their hourly counts. The day is read in batches of ids, with a pause between them, so the
/// copy never holds a long transaction and searches keep their budgets while it runs. Each batch records how far it
/// came, so a copy that stopped resumes after its last batch and copies nothing twice.
/// </summary>
/// <param name="dataSource">The database.</param>
/// <param name="logger">Says how many lines a day kept.</param>
internal sealed partial class LogKeepCopy(NpgsqlDataSource dataSource, ILogger<LogKeepCopy> logger)
{
    /// <summary>The most lines one batch reads.</summary>
    public const int BatchSize = 50_000;

    private const string _columns =
        "id, timestamp, observed_at, severity, severity_text, body, service_name, environment, trace_id, span_id, "
        + "attributes, resource_attributes, block_kind, host_name, event_type";

    /// <summary>The pause between batches, so the copy leaves room for searches and writes.</summary>
    public TimeSpan Pause { get; init; } = TimeSpan.FromMilliseconds(200);

    /// <summary>Copies the lines of a day that match a rule; a line keeps the days of the first rule it matches.</summary>
    /// <param name="day">The day, whose partition still exists.</param>
    /// <param name="rules">The keep rules, in order.</param>
    /// <param name="cancellationToken">Cancels the copy between batches; it resumes on the next run.</param>
    /// <returns>How many lines were copied.</returns>
    public async Task<long> CopyDayAsync(
        DateOnly day,
        IReadOnlyList<LogKeepRule> rules,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(rules);

        var compiled = rules
            .Select(rule => (Rule: rule, Condition: LogKeepingRules.Condition(rule.Query)))
            .Where(rule => rule.Condition is not null)
            .Select(rule => (rule.Rule, Condition: rule.Condition!))
            .ToList();

        if (compiled.Count == 0)
        {
            return 0;
        }

        // The name is built from a date this method formatted itself, so it is safe to inline.
        var partition = $"storage.log_record_{day.ToString("yyyyMMdd", CultureInfo.InvariantCulture)}";

        foreach (var month in compiled.Select(rule => Month(day.AddDays(rule.Rule.Days))).Distinct())
        {
            await EnsureMonthAsync(month, cancellationToken);
        }

        var after = await ProgressAsync(day, cancellationToken);
        long copied = 0;

        while (await LastOfBatchAsync(partition, after, cancellationToken) is { } upTo)
        {
            copied += await CopyBatchAsync(partition, day, compiled, after, upTo, cancellationToken);
            after = upTo;

            await Task.Delay(Pause, cancellationToken);
        }

        if (copied > 0)
        {
            LogDayKept(day, copied);
        }

        return copied;
    }

    /// <summary>The first day of the month a date falls in.</summary>
    internal static DateOnly Month(DateOnly day) => new(day.Year, day.Month, 1);

    /// <summary>Builds one batch's statement: copy the matching lines, add their hourly counts, and note the batch.</summary>
    internal static NpgsqlCommand CreateBatchCommand(
        string partition,
        DateOnly day,
        IReadOnlyList<(LogKeepRule Rule, LogQueryNode Condition)> rules,
        long after,
        long upTo)
    {
        var command = new NpgsqlCommand();
        command.Parameters.AddWithValue(after);
        command.Parameters.AddWithValue(upTo);
        command.Parameters.AddWithValue(day);

        var keep = new StringBuilder("CASE");

        foreach (var (rule, condition) in rules)
        {
            keep.Append(" WHEN (true");
            LogConditionSql.Append(keep, command, condition, words: null);
            command.Parameters.AddWithValue(day.AddDays(rule.Days));
            keep.Append(CultureInfo.InvariantCulture, $") THEN ${command.Parameters.Count}::date");
        }

        keep.Append(" END");

        command.CommandText =
            $"""
            WITH matched AS (
                SELECT {_columns}, {keep} AS keep_until
                FROM {partition}
                WHERE id > $1 AND id <= $2
            ),
            copied AS (
                INSERT INTO storage.log_record_kept ({_columns}, keep_until)
                SELECT {_columns}, keep_until FROM matched WHERE keep_until IS NOT NULL
                RETURNING timestamp, environment, service_name, severity, block_kind, keep_until
            ),
            counted AS (
                INSERT INTO storage.log_kept_count_hour
                    (hour, environment, service_name, severity, block_kind, records, keep_until)
                SELECT date_trunc('hour', timestamp), environment, service_name, severity, block_kind, count(*),
                    keep_until
                FROM copied
                GROUP BY 1, 2, 3, 4, 5, 7
                ON CONFLICT (hour, service_name, severity, environment, block_kind, keep_until)
                DO UPDATE SET records = log_kept_count_hour.records + excluded.records
            ),
            noted AS (
                INSERT INTO storage.log_keep_copy (day, up_to_id) VALUES ($3, $2)
                ON CONFLICT (day) DO UPDATE SET up_to_id = excluded.up_to_id
            )
            SELECT count(*) FROM copied
            """;

        return command;
    }

    private async Task<long> CopyBatchAsync(
        string partition,
        DateOnly day,
        IReadOnlyList<(LogKeepRule Rule, LogQueryNode Condition)> rules,
        long after,
        long upTo,
        CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var command = CreateBatchCommand(partition, day, rules, after, upTo);
        command.Connection = connection;

        return (long)(await command.ExecuteScalarAsync(cancellationToken))!;
    }

    private async Task<long> ProgressAsync(DateOnly day, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand("SELECT up_to_id FROM storage.log_keep_copy WHERE day = $1");
        command.Parameters.AddWithValue(day);

        return await command.ExecuteScalarAsync(cancellationToken) is long upTo ? upTo : 0;
    }

    private async Task<long?> LastOfBatchAsync(string partition, long after, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            $"SELECT max(id) FROM (SELECT id FROM {partition} WHERE id > $1 ORDER BY id LIMIT {BatchSize}) AS batch");
        command.Parameters.AddWithValue(after);

        return await command.ExecuteScalarAsync(cancellationToken) is long last ? last : null;
    }

    private async Task EnsureMonthAsync(DateOnly month, CancellationToken cancellationToken)
    {
        var from = month.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var to = month.AddMonths(1).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var suffix = month.ToString("yyyyMM", CultureInfo.InvariantCulture);

        // Partition bounds cannot be parameters, so the SQL is built from a date this method formatted itself.
        await using var batch = dataSource.CreateBatch();

        foreach (var table in LogKeptMonths.Tables)
        {
            batch.BatchCommands.Add(new NpgsqlBatchCommand(
                $"CREATE TABLE IF NOT EXISTS storage.{table}_{suffix} PARTITION OF storage.{table} "
                + $"FOR VALUES FROM ('{from}') TO ('{to}')"));
        }

        await batch.ExecuteNonQueryAsync(cancellationToken);
    }

    [LoggerMessage(Level = LogLevel.Information, Message = "Kept {Lines} log lines of {Day} longer, by the keep rules")]
    private partial void LogDayKept(DateOnly day, long lines);
}
