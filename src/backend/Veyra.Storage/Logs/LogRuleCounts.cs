using Npgsql;
using Veyra.Core.LogRules;

namespace Veyra.Storage.Logs;

/// <summary>
/// Keeps and reads the lines each alert rule on a log query matched, per minute (ADR 0060 section 5).
/// </summary>
/// <remarks>
/// Checking every rule is one indexed read of this small table, however many lines arrive: a rule has at most one row
/// per minute and version.
/// </remarks>
/// <param name="dataSource">The database.</param>
internal sealed class LogRuleCounts(NpgsqlDataSource dataSource) : ILogRuleCounts
{
    private const string _upsert =
        """
        INSERT INTO storage.log_rule_count_minute AS count (minute, rule_id, version, lines)
        SELECT * FROM unnest($1::timestamptz[], $2::uuid[], $3::integer[], $4::bigint[])
        ON CONFLICT (rule_id, version, minute) DO UPDATE SET lines = count.lines + excluded.lines
        """;

    // Each window starts at its own minute; the earliest of them keeps the read to the partitions it needs.
    private const string _sum =
        """
        SELECT wanted.rule_id, coalesce(sum(count.lines), 0)::bigint
        FROM unnest($1::uuid[], $2::integer[], $3::timestamptz[]) AS wanted (rule_id, version, since)
        LEFT JOIN storage.log_rule_count_minute AS count
            ON count.rule_id = wanted.rule_id
            AND count.version = wanted.version
            AND count.minute >= wanted.since
            AND count.minute >= $4
            AND count.minute <= $5
        GROUP BY wanted.rule_id
        """;

    private const string _minutes =
        """
        SELECT minute, sum(lines)::bigint
        FROM storage.log_rule_count_minute
        WHERE rule_id = $1 AND minute >= $2 AND minute <= $3
        GROUP BY minute
        ORDER BY minute
        """;

    /// <summary>Adds a batch's rule counts, in the transaction that stores its lines.</summary>
    /// <param name="connection">The connection that wrote the batch, inside its open transaction.</param>
    /// <param name="counts">The lines each rule matched, per minute.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>A task that completes when the counts are added.</returns>
    public static async Task AddAsync(
        NpgsqlConnection connection,
        IReadOnlyList<LogRuleCount> counts,
        CancellationToken cancellationToken)
    {
        if (counts.Count == 0)
        {
            return;
        }

        // A fixed order of keys, so two writers adding the same minutes never deadlock.
        var ordered = counts
            .GroupBy(count => (count.Rule, count.Version, count.Minute))
            .Select(group => (group.Key, Lines: group.Sum(count => count.Lines)))
            .OrderBy(count => count.Key.Rule)
            .ThenBy(count => count.Key.Version)
            .ThenBy(count => count.Key.Minute)
            .ToList();

        await using var command = new NpgsqlCommand(_upsert, connection);
        command.Parameters.AddWithValue(ordered.Select(count => count.Key.Minute).ToArray());
        command.Parameters.AddWithValue(ordered.Select(count => count.Key.Rule).ToArray());
        command.Parameters.AddWithValue(ordered.Select(count => count.Key.Version).ToArray());
        command.Parameters.AddWithValue(ordered.Select(count => count.Lines).ToArray());

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    /// <inheritdoc />
    public async Task<IReadOnlyDictionary<Guid, long>> SumAsync(
        IReadOnlyList<LogRuleWindow> windows,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(windows);

        if (windows.Count == 0)
        {
            return new Dictionary<Guid, long>();
        }

        // The current minute counts, and the whole minutes before it: a 5-minute window at 10:07:30 reads 10:03-10:07.
        var minute = Floor(now);
        var since = windows.Select(window => minute - window.Window + TimeSpan.FromMinutes(1)).ToArray();

        await using var command = dataSource.CreateCommand(_sum);
        command.Parameters.AddWithValue(windows.Select(window => window.Rule).ToArray());
        command.Parameters.AddWithValue(windows.Select(window => window.Version).ToArray());
        command.Parameters.AddWithValue(since);
        command.Parameters.AddWithValue(since.Min());
        command.Parameters.AddWithValue(minute);

        var sums = new Dictionary<Guid, long>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        while (await reader.ReadAsync(cancellationToken))
        {
            sums[reader.GetGuid(0)] = reader.GetInt64(1);
        }

        return sums;
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<LogRuleMinute>> MinutesAsync(
        Guid rule,
        DateTimeOffset since,
        DateTimeOffset until,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(_minutes);
        command.Parameters.AddWithValue(rule);
        command.Parameters.AddWithValue(since);
        command.Parameters.AddWithValue(until);

        var minutes = new List<LogRuleMinute>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        while (await reader.ReadAsync(cancellationToken))
        {
            minutes.Add(new LogRuleMinute(reader.GetFieldValue<DateTimeOffset>(0), reader.GetInt64(1)));
        }

        return minutes;
    }

    private static DateTimeOffset Floor(DateTimeOffset at) =>
        new(at.UtcTicks - (at.UtcTicks % TimeSpan.TicksPerMinute), TimeSpan.Zero);
}
