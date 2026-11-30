using Veyra.Core.Telemetry;

namespace Veyra.Alerting.Issues;

/// <summary>
/// Keeps the issues up to date (VEY-98, ADR 0036): reads the records with an exception stored since its bookmark, in
/// batches, works out each one's issue, and adds the batch to the issues in one transaction with the new bookmark, so a
/// record is counted once or not at all. Then deletes what is too old to keep.
/// </summary>
/// <param name="records">The records with an exception, in the order stored.</param>
/// <param name="store">The issues.</param>
/// <param name="clock">The time, for retention.</param>
internal sealed class IssueTracker(IExceptionRecords records, IssueStore store, TimeProvider clock)
{
    /// <summary>The records read at a time.</summary>
    public const int BatchSize = 5_000;

    /// <summary>The batches read in one run, so a backlog is worked off without holding the job for long.</summary>
    public const int BatchesPerRun = 4;

    /// <summary>Reads what arrived since the last run and adds it to the issues.</summary>
    /// <param name="cancellationToken">Cancels the run between batches.</param>
    /// <returns>How many records were read.</returns>
    public async Task<int> RunAsync(CancellationToken cancellationToken)
    {
        var read = 0;

        for (var batch = 0; batch < BatchesPerRun; batch++)
        {
            var bookmark = await store.BookmarkAsync(cancellationToken);
            var found = await records.ReadExceptionsAfterAsync(bookmark, BatchSize, cancellationToken);

            if (found.Count == 0)
            {
                break;
            }

            // Another instance may have stored the same batch; then the next batch starts from where it got to.
            if (await store.ApplyAsync(Sightings(found), bookmark, found[^1].Id, cancellationToken))
            {
                read += found.Count;
            }

            if (found.Count < BatchSize)
            {
                break;
            }
        }

        await store.DeleteOldAsync(clock.GetUtcNow(), cancellationToken);

        return read;
    }

    /// <summary>Groups a batch of records by issue.</summary>
    /// <param name="found">The records.</param>
    /// <returns>What the batch adds to each issue.</returns>
    internal static List<IssueSighting> Sightings(IEnumerable<StoredLogRecord> found)
    {
        var issues =
            new Dictionary<(string Environment, string Key), List<(LogRecord Record, IssueFingerprint Print)>>();

        foreach (var stored in found)
        {
            var record = stored.Record;

            if (IssueFingerprint.Of(record.ServiceName, record.Attributes, record.Body) is not { } print)
            {
                continue;
            }

            var key = (record.Environment ?? string.Empty, print.Key);

            if (!issues.TryGetValue(key, out var list))
            {
                issues[key] = list = [];
            }

            list.Add((record, print));
        }

        return issues
            .Select(pair =>
            {
                var errors = pair.Value.OrderBy(error => error.Record.Timestamp).ToList();
                var first = errors[0];
                var versions = errors
                    .Select(error => error.Record.ResourceAttributes.GetValueOrDefault("service.version"))
                    .Where(version => !string.IsNullOrWhiteSpace(version))
                    .ToList();

                return new IssueSighting(
                    pair.Key.Environment,
                    pair.Key.Key,
                    first.Record.ServiceName,
                    first.Print.Type,
                    first.Print.Function,
                    first.Print.Message,
                    first.Record.Timestamp,
                    errors[^1].Record.Timestamp,
                    versions.FirstOrDefault(),
                    versions.LastOrDefault(),
                    errors.Count,
                    errors
                        .GroupBy(error => Hour(error.Record.Timestamp))
                        .ToDictionary(group => group.Key, group => group.Count()),
                    errors
                        .Where(error => Has(error.Record, "enduser.id"))
                        .GroupBy(error => error.Record.Attributes["enduser.id"], StringComparer.Ordinal)
                        .ToDictionary(group => group.Key, group => group.Max(error => error.Record.Timestamp)),
                    errors
                        .Where(error => Has(error.Record, "http.route"))
                        .GroupBy(error => error.Record.Attributes["http.route"], StringComparer.Ordinal)
                        .ToDictionary(
                            group => group.Key,
                            group => (group.Count(), group.Max(error => error.Record.Timestamp))));
            })
            .ToList();
    }

    private static bool Has(LogRecord record, string key) =>
        record.Attributes.TryGetValue(key, out var value) && !string.IsNullOrWhiteSpace(value);

    private static DateTimeOffset Hour(DateTimeOffset at) =>
        new(at.UtcDateTime.Date.AddHours(at.UtcDateTime.Hour), TimeSpan.Zero);
}
