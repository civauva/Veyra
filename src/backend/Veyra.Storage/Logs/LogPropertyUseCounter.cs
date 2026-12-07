using System.Globalization;
using Npgsql;
using Veyra.Core.LogQueries;

namespace Veyra.Storage.Logs;

/// <summary>
/// Adds up what queries ask of properties (ADR 0063, section 1) in memory, by day, property, and kind, and writes the
/// totals to <c>storage.log_property_use</c> once a minute. The planner calls it on every measured query, so it only
/// takes a lock and adds; nothing is written on the request path.
/// </summary>
/// <remarks>
/// <para>
/// The same query within the same minute is one query: Explore asks for a page, a count, and a chart of one query, and
/// paging asks again. Of those, any one refused makes it one refusal.
/// </para>
/// <para>
/// Memory is bounded: past <see cref="MostTotals"/> totals or <see cref="MostQueries"/> queries in a minute, new ones
/// are left out until the next write. Totals lost to a failed write or a restart only delay a choice; they are not
/// telemetry.
/// </para>
/// </remarks>
/// <param name="dataSource">
/// The PostgreSQL connection pool; <see langword="null"/> only in tests that do not write.
/// </param>
/// <param name="clock">The day and minute of a use.</param>
internal sealed class LogPropertyUseCounter(NpgsqlDataSource? dataSource, TimeProvider clock) : ILogPropertyUses
{
    /// <summary>The most totals kept between writes: properties times kinds, on at most two days.</summary>
    public const int MostTotals = 2_000;

    /// <summary>The most distinct queries remembered between writes.</summary>
    public const int MostQueries = 20_000;

    private readonly Lock _gate = new();
    private Dictionary<(DateOnly Day, string Name, LogPropertyKind Kind), Totals> _totals = [];

    // Each query of a minute, and whether its refusal was counted.
    private Dictionary<string, bool> _queries = new(StringComparer.Ordinal);

    /// <inheritdoc />
    public void Record(LogQueryNode condition, long checkedRecords, bool refused)
    {
        ArgumentNullException.ThrowIfNull(condition);

        var uses = LogQueryUses.Of(condition);

        if (uses.Count == 0)
        {
            return;
        }

        var now = clock.GetUtcNow();
        var day = DateOnly.FromDateTime(now.UtcDateTime);
        var key = now.ToString("yyyyMMddHHmm", CultureInfo.InvariantCulture) + " " + LogQueryUses.KeyOf(condition);

        lock (_gate)
        {
            var seen = _queries.TryGetValue(key, out var refusalCounted);

            if (seen && (!refused || refusalCounted))
            {
                return;
            }

            if (!seen && _queries.Count >= MostQueries)
            {
                return;
            }

            _queries[key] = refused || refusalCounted;

            foreach (var use in uses)
            {
                var at = (day, use.Name, use.Kind);

                if (!_totals.TryGetValue(at, out var totals))
                {
                    if (_totals.Count >= MostTotals)
                    {
                        continue;
                    }

                    totals = new Totals();
                    _totals[at] = totals;
                }

                if (!seen)
                {
                    totals.Queries++;
                    totals.CheckedRecords += checkedRecords;
                }

                if (refused)
                {
                    totals.Refusals++;
                }
            }
        }
    }

    /// <summary>Takes the totals added up since the last call, and forgets the queries of past minutes.</summary>
    /// <returns>One row per day, property, and kind.</returns>
    public IReadOnlyList<LogPropertyUseRow> Drain()
    {
        Dictionary<(DateOnly Day, string Name, LogPropertyKind Kind), Totals> totals;

        lock (_gate)
        {
            totals = _totals;
            _totals = [];
            _queries = new Dictionary<string, bool>(StringComparer.Ordinal);
        }

        return totals
            .Select(total => new LogPropertyUseRow(
                total.Key.Day,
                total.Key.Name,
                total.Key.Kind,
                total.Value.Queries,
                total.Value.Refusals,
                total.Value.CheckedRecords))
            .ToList();
    }

    /// <summary>Adds the totals since the last write to <c>storage.log_property_use</c>.</summary>
    /// <param name="cancellationToken">Cancels the write; its totals are then lost.</param>
    /// <returns>A task that completes when they are written.</returns>
    public async Task FlushAsync(CancellationToken cancellationToken)
    {
        var rows = Drain();

        if (rows.Count == 0 || dataSource is null)
        {
            return;
        }

        await using var command = dataSource.CreateCommand(
            """
            INSERT INTO storage.log_property_use AS used (day, name, kind, queries, refusals, checked_records)
            SELECT * FROM unnest($1::date[], $2::text[], $3::text[], $4::int[], $5::int[], $6::bigint[])
            ON CONFLICT (day, name, kind) DO UPDATE SET
                queries = used.queries + excluded.queries,
                refusals = used.refusals + excluded.refusals,
                checked_records = used.checked_records + excluded.checked_records
            """);
        command.Parameters.AddWithValue(rows.Select(row => row.Day).ToArray());
        command.Parameters.AddWithValue(rows.Select(row => row.Name).ToArray());
        command.Parameters.AddWithValue(rows.Select(row => LogIndexedProperties.Text(row.Kind)).ToArray());
        command.Parameters.AddWithValue(rows.Select(row => row.Queries).ToArray());
        command.Parameters.AddWithValue(rows.Select(row => row.Refusals).ToArray());
        command.Parameters.AddWithValue(rows.Select(row => row.CheckedRecords).ToArray());
        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    private sealed class Totals
    {
        public int Queries { get; set; }

        public int Refusals { get; set; }

        public long CheckedRecords { get; set; }
    }
}
