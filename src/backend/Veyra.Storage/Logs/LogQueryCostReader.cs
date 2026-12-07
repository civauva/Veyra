using System.Text;
using System.Text.Json;
using Npgsql;
using Veyra.Core.LogQueries;
using Veyra.Core.Telemetry;

namespace Veyra.Storage.Logs;

/// <summary>
/// Bounds the records a log query's checked terms step over, before the query runs (ADR 0060, section 3).
/// </summary>
/// <remarks>
/// The candidates are the records the indexed part of the query finds; the checked terms are tested on each. When the
/// counts hold the indexed part, they give the candidates exactly, hour by hour, in the time of a count; otherwise
/// PostgreSQL's estimate for the indexed part is read with <c>EXPLAIN</c>, which plans the query without running it.
/// </remarks>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
/// <param name="properties">The indexed properties, whose terms are indexed on ranges whose days all have them.</param>
internal sealed class LogQueryCostReader(NpgsqlDataSource dataSource, ILogIndexedProperties? properties = null)
    : ILogQueryCosts
{
    private static readonly TimeSpan _hour = TimeSpan.FromHours(1);

    /// <inheritdoc />
    public async Task<LogQueryCost> MeasureAsync(LogQuery query, LogQueryUse use, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(query);

        query = LogStore.Planned(query, properties);

        if (use == LogQueryUse.Group)
        {
            return await MeasureReadAsync(query, cancellationToken);
        }

        if (query.Condition is not { } condition || !LogQueryKinds.HasChecked(condition, query.IndexedProperties))
        {
            return LogQueryCost.None;
        }

        // The counts answer a count of what they keep, so nothing is checked but the seconds at the window's edges.
        if (use == LogQueryUse.Count && LogCounts.IsCountable(query))
        {
            return LogQueryCost.None;
        }

        var window = Remaining(query);
        var candidates = window with { Condition = LogQueryKinds.IndexedPart(condition, query.IndexedProperties) };

        if (LogCounts.IsCountable(candidates))
        {
            var perHour = await CountPerHourAsync(candidates, cancellationToken);
            var stepped = perHour.Sum();

            // A page stops where it is full; when the counts hold the whole query too, they say where that is.
            if (use == LogQueryUse.Page && LogCounts.IsCountable(window))
            {
                var matches = await CountPerHourAsync(window, cancellationToken);
                stepped = Stepped(perHour, matches, window.Limit + 1, window.OldestFirst);
            }

            return new LogQueryCost(stepped, Exact: true, perHour);
        }

        var estimate = await EstimateAsync(candidates, cancellationToken);

        if (use == LogQueryUse.Page && estimate > 0)
        {
            // Matches spread over the candidates fill a page after about this share of them.
            var matched = await EstimateAsync(window, cancellationToken);

            if (matched > window.Limit)
            {
                estimate = Math.Min(estimate, (long)Math.Ceiling((double)estimate * (window.Limit + 1) / matched));
            }
        }

        return new LogQueryCost(estimate, Exact: false, []);
    }

    // A grouping on the lines reads every line the indexed part of the query finds: counted exactly when the counts
    // hold that part, else estimated.
    private async Task<LogQueryCost> MeasureReadAsync(LogQuery query, CancellationToken cancellationToken)
    {
        var candidates = query with
        {
            Condition = query.Condition is { } condition
                ? LogQueryKinds.IndexedPart(condition, query.IndexedProperties)
                : null,
        };

        if (LogCounts.IsCountable(candidates))
        {
            var perHour = await CountPerHourAsync(candidates, cancellationToken);

            return new LogQueryCost(perHour.Sum(), Exact: true, perHour);
        }

        return new LogQueryCost(await EstimateAsync(candidates, cancellationToken), Exact: false, []);
    }

    // A later page reads only the part of the window after its cursor.
    private static LogQuery Remaining(LogQuery query) => query.After switch
    {
        { } after when query.OldestFirst && after.Timestamp > query.From => query with { From = after.Timestamp },
        { } after when !query.OldestFirst && after.Timestamp < query.To =>
            query with { To = after.Timestamp.AddTicks(1) },
        _ => query,
    };

    // Walks the hours in the page's order until the matches fill it, adding up the candidates stepped over.
    private static long Stepped(
        IReadOnlyList<long> candidates,
        IReadOnlyList<long> matches,
        int wanted,
        bool oldestFirst)
    {
        long stepped = 0;
        long matched = 0;

        for (var step = 0; step < candidates.Count && matched < wanted; step++)
        {
            var hour = oldestFirst ? candidates.Count - 1 - step : step;
            stepped += candidates[hour];
            matched += matches[hour];
        }

        return stepped;
    }

    // The records of each hour of the window that match the query, newest hour first, from the counts.
    private async Task<IReadOnlyList<long>> CountPerHourAsync(LogQuery query, CancellationToken cancellationToken)
    {
        var rows = await LogCounts.CountAsync(dataSource, query, _hour, cancellationToken);
        var starts = LogCountPlan.BucketStarts(query.From, query.To, _hour);
        var totals = new long[starts.Count];
        var services = query.Services is { Count: > 0 } chosen ? chosen.ToHashSet(StringComparer.Ordinal) : null;
        var excluded = (query.ExcludedServices ?? []).ToHashSet(StringComparer.Ordinal);

        // The counts are read for every service, as the summary reads them; the query's services are kept here.
        foreach (var row in rows)
        {
            if ((services is null || services.Contains(row.ServiceName)) && !excluded.Contains(row.ServiceName))
            {
                totals[LogCountPlan.BucketOf(row.Bucket!.Value, query.From, _hour)] += row.Total;
            }
        }

        Array.Reverse(totals);

        return totals;
    }

    // PostgreSQL's estimate of the records a query finds, from its plan; nothing of the query is run.
    private async Task<long> EstimateAsync(LogQuery query, CancellationToken cancellationToken)
    {
        (IReadOnlyList<string>, DateTimeOffset, DateTimeOffset)? byHour = null;

        if (!string.IsNullOrWhiteSpace(query.Text))
        {
            var lexemes = await LogWords.SplitAsync(dataSource, query.Text, cancellationToken);
            byHour = (lexemes, query.From, query.To);
        }

        var conditionWords = await LogConditionWords.SplitAsync(dataSource, query, cancellationToken);

        await using var command = dataSource.CreateCommand();
        command.Parameters.AddWithValue(query.From);
        command.Parameters.AddWithValue(query.To);

        var sql = new StringBuilder(
            "EXPLAIN (FORMAT JSON) SELECT 1 FROM storage.log_record WHERE timestamp >= $1 AND timestamp < $2");
        LogStore.AppendFilters(sql, command, query, includeServices: true, byHour, conditionWords);
        command.CommandText = sql.ToString();

        var plan = (string)(await command.ExecuteScalarAsync(cancellationToken))!;

        using var document = JsonDocument.Parse(plan);

        return (long)Math.Ceiling(document.RootElement[0].GetProperty("Plan").GetProperty("Plan Rows").GetDouble());
    }
}
