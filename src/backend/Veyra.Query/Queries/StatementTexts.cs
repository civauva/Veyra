using Veyra.Core.Activity;
using Veyra.Core.Metrics;
using Veyra.Query.Metrics;

namespace Veyra.Query.Queries;

/// <summary>
/// The text of the statements the agent ranks (VEY-96). From template 0.3.0 the statement series carry no text, since
/// a metric attribute made a series of every text: it comes as a <c>sqlserver.statement</c> record per query hash,
/// which Veyra keeps once a day. A series that still carries its text, from an older template, keeps it.
/// </summary>
internal static class StatementTexts
{
    /// <summary>The kind of record a statement's text is.</summary>
    public const string Kind = "sqlserver.statement";

    private const int _maxRecords = 20_000;

    /// <summary>Reads the text of each statement whose series do not carry it.</summary>
    /// <param name="activity">The records.</param>
    /// <param name="block">The server's block.</param>
    /// <param name="series">The statement series.</param>
    /// <param name="from">The start of the window the statements ran in.</param>
    /// <param name="end">Its end.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>Each statement's newest text, by query hash.</returns>
    public static async Task<IReadOnlyDictionary<string, string>> ReadAsync(
        IDatabaseActivitySearch activity,
        string block,
        IEnumerable<MetricSeries> series,
        DateTimeOffset from,
        DateTimeOffset end,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(activity);
        ArgumentNullException.ThrowIfNull(series);

        // The agent's own statements carry their read's name and need no text.
        var missing = series
            .Where(one => (MetricNames.Attribute(one, "query_text") ?? "").Length == 0
                && MetricNames.Attribute(one, "agent") != "true")
            .Select(one => MetricNames.Attribute(one, "query_hash") ?? "")
            .Where(hash => hash.Length > 0)
            .Distinct(StringComparer.Ordinal)
            .ToList();

        if (missing.Count == 0)
        {
            return new Dictionary<string, string>(StringComparer.Ordinal);
        }

        // A text is kept once a day, so the newest for a statement that ran in the window may be from the day before.
        var days = (int)Math.Ceiling((end - from).TotalDays) + 2;
        var records = await activity.ListRecordsAsync(
            block,
            Kind,
            from.AddDays(-1),
            end,
            missing,
            Math.Min(missing.Count * days, _maxRecords),
            cancellationToken);

        return records
            .Where(record => record.Body.Length > 0)
            .GroupBy(record => record.Key, StringComparer.Ordinal)
            .ToDictionary(
                group => group.Key,
                group => group.MaxBy(record => record.SampledAt)!.Body,
                StringComparer.Ordinal);
    }
}
