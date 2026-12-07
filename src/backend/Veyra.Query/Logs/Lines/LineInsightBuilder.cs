using Veyra.Core.Activity;
using Veyra.Core.Alerts;
using Veyra.Core.Metrics;
using Veyra.Core.Security;
using Veyra.Core.Telemetry;
using Veyra.Query.Blocking;
using Veyra.Query.Logs.Lines.Api;
using Veyra.Query.Metrics;
using Veyra.Query.Sensitive;

namespace Veyra.Query.Logs.Lines;

/// <summary>
/// Reads what Veyra knows about one opened log line beyond what it carries (ADR 0062): what its error means from the
/// catalogue, the deadlock a victim lost from the SQL Server that recorded it, and how often lines like it came.
/// </summary>
/// <param name="logs">The stored log records.</param>
/// <param name="metrics">The metric series, which name the SQL Servers Veyra monitors.</param>
/// <param name="activity">The servers' records, where their deadlocks are.</param>
/// <param name="servers">Whether a person sees a server.</param>
/// <param name="clock">The clock: the servers known now are the ones looked at.</param>
internal sealed class LineInsightBuilder(
    ILogSearch logs,
    IMetricSearch metrics,
    IDatabaseActivitySearch activity,
    DatabaseServerScope servers,
    TimeProvider clock)
{
    private const string _sqlServer = "microsoft.sql_server";

    // A stored time keeps microseconds; a browser may have rounded the line's to the millisecond.
    private static readonly TimeSpan _slack = TimeSpan.FromMilliseconds(1);

    // A server records a deadlock when it breaks it: a moment before or after its victim's client wrote the line.
    private static readonly TimeSpan _deadlockWithin = TimeSpan.FromSeconds(10);

    private static readonly LogFilterParameters _anyLine = new(
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null);

    /// <summary>Reads what Veyra knows about a line.</summary>
    /// <param name="at">The line's time.</param>
    /// <param name="id">The line's storage ID.</param>
    /// <param name="access">
    /// The person's access: the line must be in their scope, a person whose teams hide message bodies learns nothing
    /// read from them, and a deadlock needs the Databases area and a server they see (ADR 0047).
    /// </param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>What is known, or <see langword="null"/> when the person has no such line.</returns>
    public async Task<LineInsightResponse?> BuildAsync(
        DateTimeOffset at,
        long id,
        CallerAccess access,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(access);

        if (await FindAsync(at, id, access, cancellationToken) is not { } record)
        {
            return null;
        }

        // The diagnosis and the history are read from the message, which the person's teams hide.
        if (!access.ShowLogBodies)
        {
            return new LineInsightResponse(null, null);
        }

        var diagnosing = DiagnoseAsync(record, access, cancellationToken);
        var history = await HistoryAsync(record, access, cancellationToken);

        return new LineInsightResponse(await diagnosing, history);
    }

    // The line itself, through the same scope a search keeps to.
    private async Task<LogRecord?> FindAsync(
        DateTimeOffset at,
        long id,
        CallerAccess access,
        CancellationToken cancellationToken)
    {
        if (LogRequests.TryBuild(_anyLine, at - _slack, at + _slack, access, out var query) is not null)
        {
            return null;
        }

        var page = await logs.SearchAsync(query! with { Limit = 100 }, cancellationToken);

        return page.Items.FirstOrDefault(item => item.Id == id)?.Record;
    }

    private async Task<LineDiagnosisResponse?> DiagnoseAsync(
        LogRecord record,
        CallerAccess access,
        CancellationToken cancellationToken)
    {
        if (LineDiagnoses.Find(record.Body, record.Attributes) is not { } diagnosis)
        {
            return null;
        }

        var deadlock = diagnosis is { Id: LineDiagnoses.DeadlockVictimId, Session: { } session }
            && access.May(AccessArea.Databases, AreaLevel.View)
            ? await DeadlockAsync(record, session, access, cancellationToken)
            : null;

        return new LineDiagnosisResponse(
            diagnosis.Id,
            diagnosis.Headline,
            diagnosis.Meaning,
            diagnosis.Fix,
            diagnosis.Session,
            deadlock);
    }

    // The deadlock whose victim was the line's session, on a SQL Server of the line's environment the person sees.
    private async Task<LineDeadlockResponse?> DeadlockAsync(
        LogRecord record,
        int session,
        CallerAccess access,
        CancellationToken cancellationToken)
    {
        // Every server known now: the inventory counts a server from when Veyra first stored it, not from its times.
        var known = await metrics.ListBlocksAsync(
            [AlertBlockKind.Database],
            clock.GetUtcNow(),
            cancellationToken);
        var candidates = known
            .Where(seen => seen.Block.Engine == _sqlServer && seen.Environment == record.Environment)
            .Select(seen => seen.Block)
            .DistinctBy(block => block.Name)
            .ToList();

        foreach (var block in candidates)
        {
            if (!await servers.SeesAsync(access.Scope, block.Engine!, block.Server!, cancellationToken))
            {
                continue;
            }

            var recorded = await activity.ListRecordsAsync(
                block.Name,
                BlockingViewBuilder.DeadlockKind,
                record.Timestamp - _deadlockWithin,
                record.Timestamp + _deadlockWithin,
                null,
                20,
                cancellationToken);
            var lost = recorded
                .OrderBy(one => (one.SampledAt - record.Timestamp).Duration())
                .Select(one => BlockingViewBuilder.Deadlock(one.Key, one.SampledAt, one.Body))
                .FirstOrDefault(one => one.Processes.Any(process => process.Victim && process.Session == session));

            if (lost is not null)
            {
                return new LineDeadlockResponse(block.Engine!, block.Server!, DatabaseMasks.Hide(lost, access));
            }
        }

        return null;
    }

    // Lines of the service in its environment holding the message's fixed parts: by hour up to the line's own, by day
    // over two weeks, and the first of them with the version that wrote it.
    private async Task<LineHistoryResponse?> HistoryAsync(
        LogRecord record,
        CallerAccess access,
        CancellationToken cancellationToken)
    {
        var parts = LineShape.Of(record.Body);

        if (parts.Count == 0)
        {
            return null;
        }

        var text = LineShape.Query(record.ServiceName, record.Environment, parts);
        var hour = Floor(record.Timestamp, TimeSpan.FromHours(1));
        var day = Floor(record.Timestamp, TimeSpan.FromDays(1));
        var hours = await CountAsync(
            text,
            hour.AddHours(-23),
            hour.AddHours(1),
            TimeSpan.FromHours(1),
            access,
            cancellationToken);
        var days = await CountAsync(
            text,
            day.AddDays(-13),
            day.AddDays(1),
            TimeSpan.FromDays(1),
            access,
            cancellationToken);

        if (hours is null || days is null)
        {
            return null;
        }

        var first = await FirstAsync(text, days, access, cancellationToken);

        return new LineHistoryResponse(
            text,
            hours,
            days,
            first?.Timestamp,
            first is null ? null : Version(first),
            Version(record));
    }

    // The first line within the oldest day that had one: narrowed to its hour, then its minute, then read.
    private async Task<LogRecord?> FirstAsync(
        string text,
        IReadOnlyList<LineCountResponse> days,
        CallerAccess access,
        CancellationToken cancellationToken)
    {
        if (days.FirstOrDefault(one => one.Count > 0) is not { } firstDay)
        {
            return null;
        }

        var hours = await CountAsync(
            text,
            firstDay.At,
            firstDay.At.AddDays(1),
            TimeSpan.FromHours(1),
            access,
            cancellationToken);

        if (hours?.FirstOrDefault(one => one.Count > 0) is not { } firstHour)
        {
            return null;
        }

        var minutes = await CountAsync(
            text,
            firstHour.At,
            firstHour.At.AddHours(1),
            TimeSpan.FromMinutes(1),
            access,
            cancellationToken);

        if (minutes?.FirstOrDefault(one => one.Count > 0) is not { } firstMinute
            || Query(text, firstMinute.At, firstMinute.At.AddMinutes(1), access) is not { } query)
        {
            return null;
        }

        var page = await logs.SearchAsync(query with { Limit = 100 }, cancellationToken);

        return page.Items.Select(item => item.Record).MinBy(line => line.Timestamp);
    }

    private async Task<IReadOnlyList<LineCountResponse>?> CountAsync(
        string text,
        DateTimeOffset from,
        DateTimeOffset to,
        TimeSpan bucket,
        CallerAccess access,
        CancellationToken cancellationToken)
    {
        if (Query(text, from, to, access) is not { } query)
        {
            return null;
        }

        var summary = await logs.SummarizeAsync(query, bucket, cancellationToken);

        return summary.Buckets.Select(one => new LineCountResponse(one.Start, one.Total)).ToList();
    }

    private static LogQuery? Query(string text, DateTimeOffset from, DateTimeOffset to, CallerAccess access) =>
        LogRequests.TryBuild(_anyLine with { Q = text }, from, to, access, out var query) is null ? query : null;

    private static string? Version(LogRecord record) => record.ResourceAttributes.GetValueOrDefault("service.version");

    private static DateTimeOffset Floor(DateTimeOffset at, TimeSpan size)
    {
        var utc = at.ToUniversalTime();

        return new DateTimeOffset(utc.Ticks - (utc.Ticks % size.Ticks), TimeSpan.Zero);
    }
}
