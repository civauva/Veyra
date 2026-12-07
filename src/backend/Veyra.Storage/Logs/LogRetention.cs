using System.Globalization;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Npgsql;
using Veyra.Core.LogKeeping;
using Veyra.Core.Telemetry;
using Veyra.Storage.Schema;

namespace Veyra.Storage.Logs;

/// <summary>
/// Removes old logs: by age, and by size when a storage budget is set. Also reports how much space logs use.
/// </summary>
/// <remarks>
/// <para>
/// Whole daily partitions are dropped, which is instant and frees disk at once, unlike deleting rows. A day's records
/// and its counts (ADR 0015) are dropped together. Only the default partitions, which catch records with unusual
/// timestamps, have their old rows deleted one by one.
/// </para>
/// <para>
/// The size budget is Veyra's disk guard. Veyra cannot see free space on the database host, so it keeps log storage
/// under a configured size instead: when over budget, it drops the oldest days first and logs a warning for each.
/// Today's partition is never dropped by the budget.
/// </para>
/// </remarks>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
/// <param name="options">The Storage settings: retention days and the size budget.</param>
/// <param name="clock">The clock that decides what is old.</param>
/// <param name="logger">Receives what was removed.</param>
/// <param name="keepRules">The keep rules (ADR 0060 section 7); without them no line is kept longer.</param>
/// <param name="keepCopy">Copies a day's lines that match a keep rule before the day goes.</param>
internal sealed partial class LogRetention(
    NpgsqlDataSource dataSource,
    IOptionsMonitor<StorageOptions> options,
    TimeProvider clock,
    ILogger<LogRetention> logger,
    LogKeepRuleStore? keepRules = null,
    LogKeepCopy? keepCopy = null) : ILogStorageUsage
{
    private const double _bytesPerGigabyte = 1024d * 1024 * 1024;

    // How long a measurement of the partitions is given again (VEY-176). The Overview's snapshot, the data flow, and
    // the digest ask on every read, each costing several statements on a small server, and sizes move slowly.
    private static readonly TimeSpan _measuredFor = TimeSpan.FromMinutes(1);

    private readonly RecentAnswer<Measurement> _recentMeasurement = new(clock, _measuredFor);

    /// <summary>Applies retention and the size budget as of now.</summary>
    /// <param name="cancellationToken">Cancels the run.</param>
    /// <returns>What was removed.</returns>
    public Task<RetentionResult> ApplyAsync(CancellationToken cancellationToken) =>
        ApplyAsync(clock.GetUtcNow(), cancellationToken);

    /// <summary>Applies retention and the size budget as of the given time.</summary>
    /// <param name="now">The time to measure age from.</param>
    /// <param name="cancellationToken">Cancels the run.</param>
    /// <returns>What was removed.</returns>
    public async Task<RetentionResult> ApplyAsync(DateTimeOffset now, CancellationToken cancellationToken)
    {
        var settings = options.CurrentValue;
        var today = DateOnly.FromDateTime(now.UtcDateTime);
        var firstDayKept = today.AddDays(-settings.LogRetentionDays);
        var dropped = new List<string>();
        var rules = keepRules is null ? [] : await keepRules.ListAsync(cancellationToken);

        // 1. By age: every daily partition before the first day kept, after the keep rules copied its lines.
        var partitions = await ListPartitionsAsync(cancellationToken);

        foreach (var partition in partitions.Where(p => p.Day < firstDayKept))
        {
            await KeepAsync(partition, rules, cancellationToken);
            await DropAsync(partition, cancellationToken);
            dropped.Add(partition.Name);
            LogDroppedForAge(partition.Name, settings.LogRetentionDays);
        }

        var deleted = await DeleteOldDefaultRowsAsync(firstDayKept, cancellationToken);

        // Kept lines go a month at a time, once every day of their month has passed (ADR 0060 section 7).
        foreach (var (month, _) in await LogKeptMonths.ListAsync(dataSource, cancellationToken))
        {
            if (month.AddMonths(1) <= today)
            {
                var name = KeptName(month);
                await LogKeptMonths.DropAsync(dataSource, month, cancellationToken);
                dropped.Add(name);
                LogKeptMonthExpired(name);
            }
        }

        // 2. By size: oldest first, never today or later, until log storage fits the budget again.
        if (settings.MaxLogStorageGigabytes is { } budgetGigabytes)
        {
            var budget = (long)(budgetGigabytes * _bytesPerGigabyte);
            var remaining = partitions.Where(p => p.Day >= firstDayKept).OrderBy(p => p.Day).ToList();
            var normal = remaining.Sum(p => p.Bytes) + await DefaultPartitionBytesAsync(cancellationToken);
            var kept = (await LogKeptMonths.ListAsync(dataSource, cancellationToken)).Sum(month => month.Bytes);

            // The oldest normal days first, their matching lines kept as for their age; the kept lines count too.
            foreach (var partition in remaining.Where(p => p.Day < today))
            {
                if (normal + kept <= budget)
                {
                    break;
                }

                await KeepAsync(partition, rules, cancellationToken);
                await DropAsync(partition, cancellationToken);
                dropped.Add(partition.Name);
                normal -= partition.Bytes;
                LogDroppedForSize(partition.Name, budgetGigabytes);
            }

            // Then the kept month that expires first, measured again after the copies.
            var months = await LogKeptMonths.ListAsync(dataSource, cancellationToken);
            kept = months.Sum(month => month.Bytes);

            foreach (var (month, bytes) in months)
            {
                if (normal + kept <= budget)
                {
                    break;
                }

                var name = KeptName(month);
                await LogKeptMonths.DropAsync(dataSource, month, cancellationToken);
                kept -= bytes;
                dropped.Add(name);
                LogDroppedForSize(name, budgetGigabytes);
            }
        }

        // Removed days are gone from the usage at once, not when the shared measurement runs out.
        if (dropped.Count > 0 || deleted > 0)
        {
            _recentMeasurement.Forget();
        }

        return new RetentionResult(dropped, deleted);
    }

    /// <inheritdoc />
    /// <remarks>
    /// The partitions are measured once a minute and the measurement shared by every caller; the budget and the
    /// retention come from the settings each time, so a saved setting shows at once.
    /// </remarks>
    public async Task<LogStorageUsage> GetUsageAsync(CancellationToken cancellationToken)
    {
        var measurement = await _recentMeasurement.GetAsync(
            shared => MeasureAsync(clock.GetUtcNow(), shared),
            cancellationToken);

        return Usage(measurement);
    }

    /// <summary>Measures log storage as of the given time.</summary>
    /// <remarks>
    /// The daily average covers the last seven full days before today. Empty days at the start, which exist because
    /// partitions are created around today before any record arrives, are left out so a new installation does not
    /// report a misleadingly small average.
    /// </remarks>
    /// <param name="now">The time that decides which day is today.</param>
    /// <param name="cancellationToken">Cancels the measurement.</param>
    /// <returns>The size, the budget, and the recent daily growth.</returns>
    public async Task<LogStorageUsage> GetUsageAsync(DateTimeOffset now, CancellationToken cancellationToken) =>
        Usage(await MeasureAsync(now, cancellationToken));

    /// <summary>The usage of a measurement, with the budget and the retention the settings hold now.</summary>
    private LogStorageUsage Usage(Measurement measurement)
    {
        var settings = options.CurrentValue;
        long? budget = settings.MaxLogStorageGigabytes is { } gigabytes ? (long)(gigabytes * _bytesPerGigabyte) : null;

        return new LogStorageUsage(measurement.UsedBytes, budget, settings.LogRetentionDays, measurement.DailyBytes);
    }

    /// <summary>Measures the space logs take and their recent daily growth, from the partitions.</summary>
    private async Task<Measurement> MeasureAsync(DateTimeOffset now, CancellationToken cancellationToken)
    {
        var today = DateOnly.FromDateTime(now.UtcDateTime);
        var partitions = await ListPartitionsAsync(cancellationToken);
        var used = partitions.Sum(p => p.Bytes) + await DefaultPartitionBytesAsync(cancellationToken)
            + await KeptBytesAsync(cancellationToken);

        var fullDays = partitions.Where(p => p.Day < today && p.Day >= today.AddDays(-7)).ToList();

        while (fullDays.Count > 0 && await IsEmptyAsync(fullDays[0].Name, cancellationToken))
        {
            fullDays.RemoveAt(0);
        }

        long? daily = fullDays.Count == 0 ? null : fullDays.Sum(p => p.Bytes) / fullDays.Count;

        return new Measurement(used, daily);
    }

    private async Task<bool> IsEmptyAsync(string partition, CancellationToken cancellationToken)
    {
        // The name comes from pg_class and was checked to be log_record_ followed by a date, so it is safe to inline.
        await using var command = dataSource.CreateCommand($"SELECT NOT EXISTS (SELECT 1 FROM storage.{partition})");

        return (bool)(await command.ExecuteScalarAsync(cancellationToken))!;
    }

    /// <summary>Lists the days of logs with their records' partition and the size of the records and counts.</summary>
    private async Task<List<Partition>> ListPartitionsAsync(CancellationToken cancellationToken)
    {
        var days = new Dictionary<DateOnly, (string? Name, long Bytes)>();

        foreach (var table in LogPartitions.Tables)
        {
            foreach (var (name, day, bytes) in await DailyPartitions.ListAsync(dataSource, table, cancellationToken))
            {
                var (recordsName, sum) = days.GetValueOrDefault(day);
                days[day] = (table == LogPartitions.Tables[0] ? name : recordsName, sum + bytes);
            }
        }

        // Records and counts get their partitions together, so a day always has a records partition.
        return days
            .Where(day => day.Value.Name is not null)
            .Select(day => new Partition(day.Value.Name!, day.Key, day.Value.Bytes))
            .OrderBy(partition => partition.Day)
            .ToList();
    }

    /// <summary>Drops a day: its records, its counts, and its places in the backfills.</summary>
    private async Task DropAsync(Partition partition, CancellationToken cancellationToken)
    {
        var day = partition.Day.ToString("yyyyMMdd", CultureInfo.InvariantCulture);

        // The names are built from a date this method formatted itself, so they are safe to inline.
        var tables = string.Join(", ", LogPartitions.Tables.Select(table => $"storage.{table}_{day}"));

        await ExecuteAsync(
            cancellationToken,
            ($"DROP TABLE IF EXISTS {tables}", []),
            ("DELETE FROM storage.log_count_backfill WHERE day = $1", [partition.Day]),
            ("DELETE FROM storage.log_keep_copy WHERE day = $1", [partition.Day]),
            ("DELETE FROM storage.log_terms_backfill WHERE day = $1", [partition.Day]));
    }

    /// <summary>Copies a day's lines that match a keep rule before the day goes (ADR 0060 section 7).</summary>
    private async Task KeepAsync(Partition partition, IReadOnlyList<LogKeepRule> rules, CancellationToken cancellationToken)
    {
        if (keepCopy is not null && rules.Count > 0)
        {
            await keepCopy.CopyDayAsync(partition.Day, rules, cancellationToken);
        }
    }

    private async Task<long> KeptBytesAsync(CancellationToken cancellationToken) =>
        (await LogKeptMonths.ListAsync(dataSource, cancellationToken)).Sum(month => month.Bytes);

    private static string KeptName(DateOnly month) =>
        $"log_record_kept_{month.ToString("yyyyMM", CultureInfo.InvariantCulture)}";

    private async Task<long> DeleteOldDefaultRowsAsync(DateOnly firstDayKept, CancellationToken cancellationToken)
    {
        var before = new DateTimeOffset(firstDayKept.ToDateTime(TimeOnly.MinValue), TimeSpan.Zero);

        await ExecuteAsync(
            cancellationToken,
            ("DELETE FROM storage.log_count_minute_default WHERE minute < $1", [before]),
            ("DELETE FROM storage.log_count_hour_default WHERE hour < $1", [before]),
            ("DELETE FROM storage.log_property_hour_default WHERE hour < $1", [before]),
            ("DELETE FROM storage.log_rule_count_minute_default WHERE minute < $1", [before]),
            ("DELETE FROM storage.log_group_count_minute_default WHERE minute < $1", [before]),
            ("DELETE FROM storage.log_group_count_hour_default WHERE hour < $1", [before]),
            ("DELETE FROM storage.log_number_hour_default WHERE hour < $1", [before]),
            ("DELETE FROM storage.log_count_backfill WHERE day < $1", [firstDayKept]),
            ("DELETE FROM storage.log_terms_backfill WHERE day < $1", [firstDayKept]));

        await using var command = dataSource.CreateCommand(
            "DELETE FROM storage.log_record_default WHERE timestamp < $1");
        command.Parameters.AddWithValue(before);

        return await command.ExecuteNonQueryAsync(cancellationToken);
    }

    /// <summary>Runs several statements in one round trip.</summary>
    private async Task ExecuteAsync(
        CancellationToken cancellationToken,
        params (string Sql, object[] Values)[] statements)
    {
        await using var batch = dataSource.CreateBatch();

        foreach (var (sql, values) in statements)
        {
            var command = new NpgsqlBatchCommand(sql);

            foreach (var value in values)
            {
                command.Parameters.Add(new NpgsqlParameter { Value = value });
            }

            batch.BatchCommands.Add(command);
        }

        await batch.ExecuteNonQueryAsync(cancellationToken);
    }

    private async Task<long> DefaultPartitionBytesAsync(CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            SELECT pg_total_relation_size('storage.log_record_default')
                + pg_total_relation_size('storage.log_count_minute_default')
                + pg_total_relation_size('storage.log_count_hour_default')
                + pg_total_relation_size('storage.log_property_hour_default')
                + pg_total_relation_size('storage.log_rule_count_minute_default')
                + pg_total_relation_size('storage.log_group_count_minute_default')
                + pg_total_relation_size('storage.log_group_count_hour_default')
                + pg_total_relation_size('storage.log_number_hour_default')
            """);

        return (long)(await command.ExecuteScalarAsync(cancellationToken))!;
    }

    [LoggerMessage(
        Level = LogLevel.Information,
        Message = "Retention dropped log partition {Partition}, older than {Days} days")]
    private partial void LogDroppedForAge(string partition, int days);

    [LoggerMessage(
        Level = LogLevel.Information,
        Message = "Retention dropped the kept log lines of {Partition}: every day of their month has passed")]
    private partial void LogKeptMonthExpired(string partition);

    [LoggerMessage(
        Level = LogLevel.Warning,
        Message = "Disk guard dropped log partition {Partition}: log storage was over its {Budget} GB budget")]
    private partial void LogDroppedForSize(string partition, double budget);

    private sealed record Partition(string Name, DateOnly Day, long Bytes);

    /// <summary>What a measurement of the partitions found, without the settings.</summary>
    /// <param name="UsedBytes">The space logs take, their counts and default partitions included.</param>
    /// <param name="DailyBytes">The average of the last full days, or null before the first.</param>
    private sealed record Measurement(long UsedBytes, long? DailyBytes);
}
