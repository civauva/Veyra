using Npgsql;
using Veyra.Core.Traces;

namespace Veyra.Storage.Traces;

/// <summary>
/// Counts each trace's spans per day as they are stored (VEY-165, ADR 0057), so the trace list can order and filter by
/// span count without counting the spans of thousands of traces on each read.
/// </summary>
internal static class TraceSpans
{
    /// <summary>The partitioned table in the <c>storage</c> schema, with a partition for each day of spans.</summary>
    public const string Table = "trace_spans";

    private const string _upsert =
        """
        INSERT INTO storage.trace_spans AS total (day, trace_id, spans)
        SELECT day, trace_id, spans
        FROM unnest($1::timestamptz[], $2::bytea[], $3::int[]) AS batch(day, trace_id, spans)
        ON CONFLICT (trace_id, day) DO UPDATE SET spans = total.spans + excluded.spans
        """;

    /// <summary>Adds a batch of spans to the counts, in the transaction that stores them.</summary>
    /// <param name="connection">The connection that wrote the batch, inside its open transaction.</param>
    /// <param name="spans">The spans stored.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>A task that completes when the counts are added.</returns>
    public static async Task AddAsync(
        NpgsqlConnection connection,
        IReadOnlyList<Span> spans,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(spans);

        // A fixed key order, so two writers adding to the same traces never deadlock.
        var rows = spans
            .GroupBy(span => (Day: Day(span.Start), span.TraceId))
            .OrderBy(group => group.Key.TraceId, StringComparer.Ordinal)
            .ThenBy(group => group.Key.Day)
            .Select(group => (group.Key.Day, group.Key.TraceId, Spans: group.Count()))
            .ToList();

        if (rows.Count == 0)
        {
            return;
        }

        await using var command = new NpgsqlCommand(_upsert, connection);
        command.Parameters.AddWithValue(rows.Select(row => row.Day).ToArray());
        command.Parameters.AddWithValue(rows.Select(row => Convert.FromHexString(row.TraceId)).ToArray());
        command.Parameters.AddWithValue(rows.Select(row => row.Spans).ToArray());

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    // Midnight UTC of the day a span started on: the partition it is counted in.
    private static DateTimeOffset Day(DateTimeOffset start) =>
        new(start.UtcDateTime.Date, TimeSpan.Zero);
}
