using Veyra.Core.Telemetry;

namespace Veyra.Storage.Logs;

/// <summary>
/// Where a read of log lines or their counts looks (ADR 0060 section 7): the normal tables, or, when its window starts
/// before the normal retention, those together with the lines kept longer by a keep rule. Lines older than the
/// retention that are still stored, such as those with a wrong clock, stay found; a day being copied is read once.
/// </summary>
internal static class LogKeptSources
{
    /// <summary>The columns of <c>storage.log_record</c>, which <c>storage.log_record_kept</c> repeats.</summary>
    private const string _recordColumns =
        "id, timestamp, observed_at, severity, severity_text, body, service_name, environment, trace_id, span_id, "
        + "attributes, resource_attributes, block_kind, host_name, event_type";

    private const string _countColumns = "environment, service_name, severity, block_kind, records";

    /// <summary>The lines to read from: <c>storage.log_record</c>, or it and the kept lines.</summary>
    /// <param name="query">The query, with <see cref="LogQuery.KeptBefore"/>.</param>
    /// <param name="from">The start of the part being read.</param>
    /// <returns>A table, or a subquery with the table's name and columns.</returns>
    public static string Records(LogQuery query, DateTimeOffset from)
    {
        if (query.KeptBefore is not { } keptBefore || from >= keptBefore)
        {
            return "storage.log_record";
        }

        return $"(SELECT {_recordColumns} FROM storage.log_record "
            + $"UNION ALL SELECT {_recordColumns} FROM storage.log_record_kept kept "
            + $"WHERE {NotCopying("kept.timestamp")}) AS log_record";
    }

    /// <summary>
    /// The counts to read from: a count table, or it and the kept lines' hourly counts. The kept counts are per hour,
    /// so a chart of minutes puts each kept hour's lines at its start.
    /// </summary>
    /// <param name="query">The query, with <see cref="LogQuery.KeptBefore"/>.</param>
    /// <param name="from">The start of the segment being read.</param>
    /// <param name="table">The count table, <c>storage.log_count_minute</c> or <c>storage.log_count_hour</c>.</param>
    /// <param name="time">Its time column, <c>minute</c> or <c>hour</c>.</param>
    /// <returns>The table, or a subquery with its name and columns.</returns>
    public static string Counts(LogQuery query, DateTimeOffset from, string table, string time)
    {
        if (query.KeptBefore is not { } keptBefore || from >= keptBefore)
        {
            return table;
        }

        return $"(SELECT {time}, {_countColumns} FROM {table} "
            + $"UNION ALL SELECT hour AS {time}, {_countColumns} FROM storage.log_kept_count_hour kept "
            + $"WHERE {NotCopying("kept.hour")}) AS counts";
    }

    // A day being copied is still in storage.log_record, and its row in storage.log_keep_copy goes with its partition,
    // so its kept lines are left out until then and no line is read twice.
    private static string NotCopying(string time) =>
        $"NOT EXISTS (SELECT 1 FROM storage.log_keep_copy copy WHERE copy.day = ({time} AT TIME ZONE 'UTC')::date)";
}
