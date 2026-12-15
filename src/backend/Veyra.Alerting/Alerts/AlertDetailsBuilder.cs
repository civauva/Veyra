using Microsoft.Extensions.Options;
using Veyra.Alerting.Api;
using Veyra.Alerting.Catalog;
using Veyra.Alerting.LogRules;
using Veyra.Alerting.Notifications;
using Veyra.Alerting.NotReporting;
using Veyra.Core.Agents;
using Veyra.Core.Alerts;
using Veyra.Core.Jobs;
using Veyra.Core.LogRules;
using Veyra.Core.Metrics;
using Veyra.Core.Metrics.Health;
using Veyra.Core.Telemetry;

namespace Veyra.Alerting.Alerts;

/// <summary>
/// Puts together the alert details screen: the alert, its timeline with notifications, and the measure of its rule.
/// An error-rate alert shows the error rate around it and its most frequent errors; a disk alert the disk's week
/// and the host's other disks; a latency alert the service's request durations and its slowest routes.
/// </summary>
/// <param name="alerts">The alerts and their events.</param>
/// <param name="deliveries">The notifications about them.</param>
/// <param name="logs">The stored logs, for the error-rate chart and the top errors.</param>
/// <param name="metrics">The disk and latency figures, for the metric rules.</param>
/// <param name="options">The Alerting settings with the rules' thresholds.</param>
/// <param name="clock">The current time, which ends the chart of an open alert.</param>
/// <param name="logRules">The rules on log queries, for their alerts' details; none in other tests.</param>
/// <param name="ruleCounts">The lines each rule on a log query matched per minute.</param>
/// <param name="blocks">The inventory of blocks, for when a silent one last sent (VEY-249).</param>
/// <param name="servers">The database servers agents read, for why one is silent (VEY-249).</param>
internal sealed class AlertDetailsBuilder(
    AlertStore alerts,
    DeliveryStore deliveries,
    ILogSearch logs,
    IMetricHealth metrics,
    IOptionsMonitor<AlertingOptions> options,
    TimeProvider clock,
    LogRuleStore? logRules = null,
    ILogRuleCounts? ruleCounts = null,
    IMetricSearch? blocks = null,
    IDatabaseServerStatuses? servers = null)
{
    /// <summary>How many error messages the details show.</summary>
    public const int TopErrorCount = 5;

    // The chart starts this long before the alert opened, to show what normal looked like.
    private static readonly TimeSpan _before = TimeSpan.FromMinutes(30);

    // And runs this long past the resolution, to show that it stayed resolved.
    private static readonly TimeSpan _after = TimeSpan.FromMinutes(10);

    // A disk changes slowly: its chart shows the week before the alert, and a day after it resolved.
    private static readonly TimeSpan _diskBefore = TimeSpan.FromDays(7);
    private static readonly TimeSpan _diskAfter = TimeSpan.FromDays(1);

    // The catalog rules that count a server's errors, whose details list the errors they counted (VEY-61).
    private static readonly HashSet<string> _errorRules =
        new(StringComparer.Ordinal)
        {
            "db-severe-error",
            "db-memory-error",
            "db-login-failures",
            "db-read-retry",
            "db-slow-io",
        };

    // The disk rules count over a day and an hour (VEY-249); the others over 15 minutes.
    private static readonly Dictionary<string, TimeSpan> _errorWindows = new(StringComparer.Ordinal)
    {
        ["db-read-retry"] = TimeSpan.FromDays(1),
        ["db-slow-io"] = TimeSpan.FromHours(1),
    };

    // The catalog rule whose details show the machine's and SQL Server's memory (VEY-106).
    private const string _memoryRule = "db-os-memory-low";

    // They count over the last 15 minutes (ADR 0020).
    private static readonly TimeSpan _errorWindow = TimeSpan.FromMinutes(15);

    // Long alerts get wider buckets, so the chart never has more points than this.
    private const int _maxPoints = 240;

    /// <summary>Builds the details of one alert, with its chart around the alert.</summary>
    /// <param name="id">The alert's ID.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The details, or <see langword="null"/> when there is no alert with this ID.</returns>
    public Task<AlertDetailsResponse?> BuildAsync(Guid id, CancellationToken cancellationToken) =>
        BuildAsync(id, null, cancellationToken);

    /// <summary>
    /// Builds the details of one alert. Its chart covers the window the person chose (ADR 0022), or runs around the
    /// alert without one. What the alert counted, such as its errors and routes, stays the alert's own.
    /// </summary>
    /// <param name="id">The alert's ID.</param>
    /// <param name="window">The window of the chart, or <see langword="null"/> for the time around the alert.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The details, or <see langword="null"/> when there is no alert with this ID.</returns>
    public Task<AlertDetailsResponse?> BuildAsync(
        Guid id,
        AlertWindow? window,
        CancellationToken cancellationToken) =>
        BuildAsync(id, window, null, cancellationToken);

    /// <summary>
    /// Builds the details of one alert for one reader: the messages to a person's own channel (ADR 0065) are shown
    /// only to that person.
    /// </summary>
    /// <param name="id">The alert's ID.</param>
    /// <param name="window">The window of the chart, or <see langword="null"/> for the time around the alert.</param>
    /// <param name="viewer">Who reads them; <see langword="null"/> shows no person's own channel.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The details, or <see langword="null"/> when there is no alert with this ID.</returns>
    public async Task<AlertDetailsResponse?> BuildAsync(
        Guid id,
        AlertWindow? window,
        Guid? viewer,
        CancellationToken cancellationToken)
    {
        if (await alerts.GetAsync(id, cancellationToken) is not { } alert)
        {
            return null;
        }

        var now = clock.GetUtcNow();
        var events = await alerts.ListEventsAsync(id, cancellationToken);
        var sent = await deliveries.ListForAlertAsync(id, viewer, cancellationToken);
        var peakAt = await alerts.GetPeakAtAsync(id, cancellationToken);
        var incident = await alerts.GetIncidentOfAsync(id, cancellationToken);
        var logRule = LogRuleIds.TryParse(alert.Rule, out var logRuleId) && logRules is not null
            ? await logRules.FindAsync(logRuleId, cancellationToken)
            : null;

        // Read now, so the thresholds below are the rule's as it is.
        if (logRule is not null)
        {
            LogRuleTitles.Remember(logRule);
        }

        var rules = RuleSettings.For(alert.Rule, options.CurrentValue);
        var worst = events.Select(e => e.Severity).Append(alert.Severity).Max();

        AlertSeriesResponse? series = null;
        IReadOnlyList<LogMessageGroup> topErrors = [];
        DiskDetailsResponse? disk = null;
        LatencyDetailsResponse? latency = null;
        IReadOnlyList<ServerErrorResponse>? serverErrors = null;
        MemoryDetailsResponse? memory = null;
        LogRuleDetailsResponse? logDetails = null;
        SilenceDetailsResponse? silence = null;

        switch (alert.Rule)
        {
            case var rule when _errorRules.Contains(rule) && RuleCatalog.Find(rule) is { } errorRule:
                // From the start of the 15 minutes the rule counts over: the errors that opened it count too.
                serverErrors = (await metrics.ListServerErrorsAsync(
                        alert.Subject.Name,
                        errorRule.Measure,
                        alert.OpenedAt - _errorWindows.GetValueOrDefault(rule, _errorWindow),
                        alert.ResolvedAt ?? now,
                        cancellationToken))
                    .Select(error => new ServerErrorResponse(error.At, error.Error, error.Severity, error.Message))
                    .ToList();
                break;
            case AlertRules.DiskSpace or AlertRules.DiskFilling:
                disk = await DiskAsync(alert, window, now, cancellationToken);
                break;
            case AlertRules.LatencyP95:
                latency = await LatencyAsync(alert, window, now, cancellationToken);
                break;
            case _memoryRule:
                // The last day up to now, or to when it resolved: how often the flag came and went, and the figures
                // that tell a passing moment from a machine short of memory (VEY-106).
                var end = alert.ResolvedAt ?? now;
                memory = MemoryDetailsResponse.From(
                    await metrics.ReadMemoryAsync(alert.Subject.Name, end.AddDays(-1), end, cancellationToken));
                break;
            case AlertRules.DatabaseBlocking
                or AlertRules.DatabaseDeadlocks
                or AlertRules.DatabaseLongQuery
                or AlertRules.DatabaseBackupAge
                or AlertRules.DatabaseAgentJob
                or AlertRules.DatabaseConnections
                or AlertRules.DatabaseWraparound:
                // The server's own screen shows its metrics and queries; the details link to it.
                break;
            case AlertRules.NPlusOne:
                // The service's screen lists the route's calls, and its traces show the repeats (ADR 0035).
                break;
            case AlertRules.UptimeDown or AlertRules.CertificateExpiry:
                // The check's own page shows its response time, outages, and certificate (ADR 0049).
                break;
            case AlertRules.NewIssue:
                // The issue's own page shows its errors and stack trace; the details link to the service.
                break;
            case AlertRules.JobFailed:
                // The job's own page shows its runs, the failed run's steps, and its trace (ADR 0027).
                break;
            case AlertRules.AgentLoss:
                // What the agent wrote on that host while it lost telemetry: the lines say why (ADR 0032).
                topErrors = await logs.GroupMessagesAsync(
                    new LogQuery(
                        From: alert.OpenedAt - alert.Window,
                        To: alert.ResolvedAt ?? now,
                        MinimumSeverity: LogSeverity.Warning,
                        Services: [AgentTelemetry.Service],
                        Text: null,
                        TraceId: null,
                        Limit: 1,
                        After: null,
                        Hosts: [alert.Subject.Name]),
                    TopErrorCount,
                    cancellationToken);
                break;
            case AlertRules.NotReporting:
                silence = await SilenceAsync(alert, now, cancellationToken);
                break;
            case AlertRules.ContainerRestarts or AlertRules.ContainerMemory:
                // The host screen lists its containers with their memory and restarts; the details link to it.
                break;
            case var rule when LogRuleIds.IsLogRule(rule):
                // The lines its rule matched; a deleted rule's alert keeps only its facts.
                if (logRule is not null && ruleCounts is not null)
                {
                    logDetails = await LogRuleAsync(alert, logRule, ruleCounts, window, now, cancellationToken);
                }

                break;
            case var rule when RuleCatalog.Find(rule) is not null:
                // Catalog rules judge database servers too; their screens show the figures (ADR 0020).
                break;
            default:
                series = await SeriesAsync(alert, window, now, cancellationToken);

                // From the start of the window that opened the alert: the errors that set it off count too.
                var errorQuery = Query(alert, alert.OpenedAt - alert.Window, alert.ResolvedAt ?? now) with
                {
                    MinimumSeverity = LogSeverity.Error,
                };
                topErrors = await logs.GroupMessagesAsync(errorQuery, TopErrorCount, cancellationToken);
                break;
        }

        return new AlertDetailsResponse(
            Id: alert.Id,
            Rule: alert.Rule,
            Environment: alert.Environment,
            Block: AlertBlockResponse.Of(alert),
            Service: alert.Subject.Kind == AlertBlockKind.Service ? alert.Subject.Name : null,
            Severity: alert.Severity,
            Worst: worst,
            Value: alert.Value,
            Peak: alert.Peak,
            PeakAt: peakAt,
            Threshold: alert.Threshold,
            AdviceThreshold: rules.Advice,
            WarningThreshold: rules.Warning,
            CriticalThreshold: rules.Critical,
            ClearThreshold: rules.Clear,
            LowerIsWorse: AlertRules.LowerIsWorse(alert.Rule),
            WindowSeconds: (int)alert.Window.TotalSeconds,
            MinimumRecords: alert.Rule == AlertRules.ErrorRate ? options.CurrentValue.ErrorRate.MinimumRecords : null,
            MinimumRequests: alert.Rule == AlertRules.LatencyP95 ? options.CurrentValue.Latency.MinimumRequests : null,
            OpenedAt: alert.OpenedAt,
            UpdatedAt: alert.UpdatedAt,
            ResolvedAt: alert.ResolvedAt,
            Events: events.Select(e => new AlertEventResponse(
                    e.Kind,
                    e.Severity,
                    e.Value,
                    e.At,
                    sent.Where(d => d.EventId == e.Id).Select(Delivery).ToList(),
                    e.By))
                .ToList(),
            Series: series,
            TopErrors: topErrors,
            Disk: disk,
            Latency: latency,
            ServerErrors: serverErrors,
            IncidentId: incident?.Id,
            IncidentKey: incident is { } member ? IncidentState.KeyOf(member.Number) : null,
            Memory: memory,
            JobId: alert.Rule == AlertRules.JobFailed ? JobIdOf(alert) : null,
            LogRule: logDetails,
            Silence: silence);
    }

    // A failed job's alert names the service that runs it and the job (ADR 0059): the key of its runs, so the ID is
    // the one the Jobs list gives the job.
    private static string? JobIdOf(AlertState alert) => alert.Subject.Part is { } name
        ? JobIds.Encode(new JobKey(
            JobSource.Trace,
            alert.Environment,
            new TelemetryBlock(alert.Subject.Kind, alert.Subject.Name),
            name))
        : null;

    // Why a server or host stopped reporting (VEY-249), told now from the agents' state, as the Settings screen tells
    // it: the reason may have changed since the alert opened, and the page says what holds.
    private async Task<SilenceDetailsResponse> SilenceAsync(
        AlertState alert,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        var kinds = new[] { alert.Subject.Kind };
        var lastFigures = blocks is null
            ? null
            : (await blocks.ListBlocksAsync(kinds, now, cancellationToken))
                .Where(block => block.Block.Name == alert.Subject.Name)
                .Select(block => (DateTimeOffset?)block.LastSeen)
                .Max();
        var statuses = servers is null ? [] : await servers.ListAsync(cancellationToken);

        if (alert.Subject.Kind == AlertBlockKind.Database
            && statuses.FirstOrDefault(status => status.Block.Name == alert.Subject.Name) is { } server)
        {
            return new SilenceDetailsResponse(
                lastFigures,
                NotReportingCauses.Name(NotReportingEvaluator.CauseOf(server.Reach)),
                server.Detail,
                server.AgentName,
                server.AgentLastSeenAt,
                []);
        }

        var carried = alert.Subject.Kind == AlertBlockKind.Host
            ? statuses
                .Where(status => status.Reach == DatabaseServerReach.AgentOffline
                    && string.Equals(status.AgentHost, alert.Subject.Name, StringComparison.Ordinal))
                .ToList()
            : [];

        return carried.Count == 0
            ? new SilenceDetailsResponse(lastFigures, NotReportingCauses.Name(NotReportingCause.NoFigures), null, null, null, [])
            : new SilenceDetailsResponse(
                lastFigures,
                NotReportingCauses.Name(NotReportingCause.AgentStopped),
                null,
                carried[0].AgentName,
                carried[0].AgentLastSeenAt,
                [.. carried.Select(status => status.Block.Name).Order(StringComparer.Ordinal)]);
    }

    private async Task<DiskDetailsResponse> DiskAsync(
        AlertState alert,
        AlertWindow? window,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        var host = alert.Subject.Name;
        var mountpoint = alert.Subject.Part ?? string.Empty;
        var (from, to) = Span(alert, window, now, _diskBefore, _diskAfter);

        var history = await metrics.ReadDiskAsync(host, mountpoint, from, to, cancellationToken);
        var disks = (await metrics.ListDisksAsync(now, cancellationToken))
            .Where(disk => disk.Host == host)
            .OrderByDescending(disk => disk.Ratio)
            .ToList();
        var current = disks.FirstOrDefault(disk => disk.Mountpoint == mountpoint);

        return new DiskDetailsResponse(
            mountpoint,
            current?.Ratio,
            current?.UsedBytes,
            current?.TotalBytes,
            current?.DaysUntilFull,
            (int)history.Bucket.TotalSeconds,
            window is null && history.Points.Count > 0 ? history.Points[0].At : from,
            to,
            history.Points,
            disks.Select(disk => new HostDiskResponse(disk.Mountpoint, disk.Ratio, disk.DaysUntilFull)).ToList());
    }

    private async Task<LatencyDetailsResponse> LatencyAsync(
        AlertState alert,
        AlertWindow? window,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        var service = alert.Subject.Name;
        var (start, end) = Span(alert, window, now, _before, _after);

        var chart = await metrics.ReadLatencyAsync(
            service,
            alert.Environment,
            start,
            end,
            cancellationToken);

        // The routes only while it was open, from the start of the window that opened it.
        var during = await metrics.ReadLatencyAsync(
            service,
            alert.Environment,
            alert.OpenedAt - alert.Window,
            alert.ResolvedAt ?? now,
            cancellationToken);

        return new LatencyDetailsResponse(
            (int)chart.Bucket.TotalSeconds,
            window is null && chart.Points.Count > 0 ? chart.Points[0].At : start,
            end,
            chart.Points,
            during.Routes);
    }

    // The lines a log rule matched per bucket, and over its window ending at each bucket, as the rule counted them.
    private static async Task<LogRuleDetailsResponse> LogRuleAsync(
        AlertState alert,
        LogRule rule,
        ILogRuleCounts counts,
        AlertWindow? window,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        var (from, end) = Span(alert, window, now, _before, _after);
        var bucket = BucketFor(end - from);
        var start = Floor(from, bucket);
        var lines = (await counts.MinutesAsync(rule.Id, start - alert.Window, end, cancellationToken))
            .ToDictionary(minute => minute.Minute, minute => minute.Lines);
        var points = new List<LogRulePointResponse>();

        for (var at = start + bucket; at - bucket < end; at += bucket)
        {
            points.Add(new LogRulePointResponse(at, Sum(lines, at - bucket, at), Sum(lines, at - alert.Window, at)));
        }

        return new LogRuleDetailsResponse(
            rule.Id,
            rule.Name,
            rule.Query,
            rule.Comparison == LogRuleComparison.Below ? "below" : "above",
            rule.Meaning,
            rule.Fix,
            (int)bucket.TotalSeconds,
            start,
            end,
            points);
    }

    // The lines counted in the whole minutes from one time up to another.
    private static long Sum(Dictionary<DateTimeOffset, long> lines, DateTimeOffset from, DateTimeOffset to)
    {
        var sum = 0L;

        for (var minute = from; minute < to; minute = minute.AddMinutes(1))
        {
            sum += lines.GetValueOrDefault(minute);
        }

        return sum;
    }

    private async Task<AlertSeriesResponse> SeriesAsync(
        AlertState alert,
        AlertWindow? window,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        var (from, end) = Span(alert, window, now, _before, _after);
        var bucket = BucketFor(end - from);
        var start = Floor(from, bucket);

        // Each point is the ratio over the rule's window ending at that point, as the rule measured it. The first
        // points need the buckets before the chart starts.
        var windowBuckets = Math.Max(1, (int)Math.Round(alert.Window / bucket));
        var queryStart = start - (bucket * (windowBuckets - 1));

        var summary = await logs.SummarizeAsync(Query(alert, queryStart, end), bucket, cancellationToken);
        var buckets = summary.Buckets;
        var points = new List<AlertPointResponse>();

        for (var index = windowBuckets - 1; index < buckets.Count; index++)
        {
            var counted = buckets.Skip(index - windowBuckets + 1).Take(windowBuckets).ToList();
            var total = counted.Sum(b => b.Total);
            var errors = counted.Sum(b => b.Errors);

            points.Add(new AlertPointResponse(
                At: buckets[index].Start + bucket,
                Total: buckets[index].Total,
                Errors: buckets[index].Errors,
                WindowTotal: total,
                WindowErrors: errors,
                Ratio: total == 0 ? null : (double)errors / total));
        }

        return new AlertSeriesResponse((int)bucket.TotalSeconds, start, end, points);
    }

    // The chart's window: the one the person chose, ending now at the latest, or the time around the alert, from
    // before it opened to a while after it resolved, or to now.
    private static (DateTimeOffset From, DateTimeOffset To) Span(
        AlertState alert,
        AlertWindow? window,
        DateTimeOffset now,
        TimeSpan before,
        TimeSpan after)
    {
        if (window is not null)
        {
            var end = window.To < now ? window.To : now;

            return (window.From, end < window.From ? window.From : end);
        }

        var to = alert.ResolvedAt is { } resolvedAt && resolvedAt + after < now ? resolvedAt + after : now;

        return (alert.OpenedAt - before, to);
    }

    private static TimeSpan BucketFor(TimeSpan span)
    {
        var minutes = Math.Max(1, (int)Math.Ceiling(span.TotalMinutes / _maxPoints));

        return TimeSpan.FromMinutes(minutes);
    }

    private static DateTimeOffset Floor(DateTimeOffset at, TimeSpan bucket) =>
        new(at.UtcTicks - (at.UtcTicks % bucket.Ticks), TimeSpan.Zero);

    // The alert's own service and environment. Records that name no environment cannot be told apart from the
    // others in a query, so an alert without one counts every environment of its service.
    private static LogQuery Query(AlertState alert, DateTimeOffset from, DateTimeOffset to) => new(
        From: from,
        To: to,
        MinimumSeverity: null,
        Services: [alert.Subject.Name],
        Text: null,
        TraceId: null,
        Limit: 1,
        After: null,
        Environments: alert.Environment is null ? null : [alert.Environment]);

    /// <summary>A delivery as the alert's and the incident's timelines show it.</summary>
    /// <param name="delivery">The stored delivery.</param>
    /// <returns>The answer, with the next try only while one is due, or the due time of a skipped message.</returns>
    public static DeliveryResponse Delivery(Delivery delivery) => new(
        delivery.ChannelId,
        delivery.ChannelName,
        delivery.ChannelKind,
        delivery.State,
        delivery.Attempts,
        delivery.LastAttemptAt,
        delivery.LastStatus,
        delivery.LastError,
        delivery.State is DeliveryState.Pending or DeliveryState.Skipped ? delivery.NextAttemptAt : null,
        delivery.SentAt,
        delivery.Notice,
        delivery.SkipReason);
}
