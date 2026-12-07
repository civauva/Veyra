using System.Globalization;
using Npgsql;

namespace Veyra.Storage.Logs;

/// <summary>
/// The monthly partitions of the kept lines and their counts (ADR 0060 section 7), named by the month of
/// <c>keep_until</c>, such as <c>log_record_kept_202703</c>. A month goes whole once its last day has passed.
/// </summary>
internal static class LogKeptMonths
{
    /// <summary>The tables partitioned by the month of <c>keep_until</c>, the lines first.</summary>
    public static readonly IReadOnlyList<string> Tables = ["log_record_kept", "log_kept_count_hour"];

    /// <summary>Lists the months that hold kept lines or counts, with the space both take.</summary>
    /// <param name="dataSource">The database.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>Each month's first day and bytes, oldest first.</returns>
    public static async Task<IReadOnlyList<(DateOnly Month, long Bytes)>> ListAsync(
        NpgsqlDataSource dataSource,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            SELECT parent.relname, child.relname, pg_total_relation_size(child.oid)
            FROM pg_inherits
            JOIN pg_class AS child ON child.oid = pg_inherits.inhrelid
            JOIN pg_class AS parent ON parent.oid = pg_inherits.inhparent
            JOIN pg_namespace ON pg_namespace.oid = parent.relnamespace
            WHERE pg_namespace.nspname = 'storage' AND parent.relname = ANY($1)
            """);
        command.Parameters.AddWithValue(Tables.ToArray());

        var months = new SortedDictionary<DateOnly, long>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        while (await reader.ReadAsync(cancellationToken))
        {
            var suffix = reader.GetString(1)[(reader.GetString(0).Length + 1)..];

            if (DateOnly.TryParseExact(
                suffix + "01",
                "yyyyMMdd",
                CultureInfo.InvariantCulture,
                DateTimeStyles.None,
                out var month))
            {
                months[month] = months.GetValueOrDefault(month) + reader.GetInt64(2);
            }
        }

        return [.. months.Select(pair => (pair.Key, pair.Value))];
    }

    /// <summary>Drops a month of kept lines and their counts, whole: no row is ever deleted.</summary>
    /// <param name="dataSource">The database.</param>
    /// <param name="month">The month's first day.</param>
    /// <param name="cancellationToken">Cancels the drop.</param>
    /// <returns>A task that completes when the month is gone.</returns>
    public static async Task DropAsync(NpgsqlDataSource dataSource, DateOnly month, CancellationToken cancellationToken)
    {
        var suffix = month.ToString("yyyyMM", CultureInfo.InvariantCulture);

        // The names are built from a date this method formatted itself, so they are safe to inline.
        await using var command = dataSource.CreateCommand(
            $"DROP TABLE IF EXISTS {string.Join(", ", Tables.Select(table => $"storage.{table}_{suffix}"))}");
        await command.ExecuteNonQueryAsync(cancellationToken);
    }
}
