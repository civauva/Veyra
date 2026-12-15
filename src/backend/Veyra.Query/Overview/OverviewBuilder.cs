using Veyra.Core.Agents;
using Veyra.Core.Alerts;
using Veyra.Core.Jobs;
using Veyra.Core.Metrics;
using Veyra.Core.Security;
using Veyra.Core.Telemetry;
using Veyra.Core.Uptime;
using Veyra.Query.Jobs;
using Veyra.Query.Metrics;
using Veyra.Query.Overview.Api;
using Veyra.Query.Resources;
using Veyra.Query.Resources.Api;
using Veyra.Query.Server;
using Veyra.Query.Systems;
using Veyra.Query.Things;
using Veyra.Query.Things.Api;

namespace Veyra.Query.Overview;

/// <summary>
/// Builds the Console look's Overview in one read (ADR 0023): every figure, panel, and table over one window, from
/// the same moment.
/// </summary>
/// <remarks>
/// <para>
/// Nothing is worked out twice. The services, hosts, and databases are the resource lists of ADR 0022, read whole, so
/// the Overview's figures are the lists' headers; the request activity and host trends are the buckets those lists
/// already read. The ingestion comes from the ingest counts, availability from the alert history, and the jobs from
/// the job runs of every source (ADR 0027), each job added up in the database.
/// </para>
/// <para>
/// The reads run side by side, so the Overview costs about what its slowest part does: the Services list, which reads
/// the overview cards' buckets (ADR 0015).
/// </para>
/// </remarks>
/// <param name="services">Builds the Services list.</param>
/// <param name="hosts">Builds the Hosts and containers list.</param>
/// <param name="databases">Builds the Databases list.</param>
/// <param name="counts">The ingest counts.</param>
/// <param name="alerts">The alerts, for those open now.</param>
/// <param name="history">The alert history, for availability.</param>
/// <param name="jobs">The job runs of every source.</param>
/// <param name="search">The stored metrics, for the jobs that run now.</param>
/// <param name="agents">Veyra's agents, for the collector health.</param>
/// <param name="things">Inventory's things (ADR 0058), for what needs you on the Simple board (ADR 0082).</param>
/// <param name="clock">The clock that decides what now is.</param>
/// <param name="uptime">
/// The uptime checks, which name a check alert's thing; null when the Uptime module is not part of the host.
/// </param>
internal sealed class OverviewBuilder(
    ServiceListBuilder services,
    HostListBuilder hosts,
    DatabaseListBuilder databases,
    IIngestCounts counts,
    IAlertStates alerts,
    IAlertHistory history,
    IJobRuns jobs,
    IMetricSearch search,
    IAgentStatuses agents,
    ThingReader things,
    TimeProvider clock,
    IUptimeHealth? uptime = null)
{
    // Every thing, not a page of them: what needs you shows the worst, and the fine are counted per kind.
    private const int _allThings = 10_000;

    private readonly RunningJobs _running = new(search);

    /// <summary>Builds the Overview of one environment, or of all of them.</summary>
    /// <param name="environment">The environment chosen in the top bar; all when null or blank.</param>
    /// <param name="span">The window; the controller has refused one that is too long.</param>
    /// <param name="collectors">Whether the agents are told, which only Admins may see (ADR 0019).</param>
    /// <param name="rows">How many rows the screen's tables have room for.</param>
    /// <param name="access">
    /// The person's access (ADR 0047): every figure, chart, and row counts only the environments and blocks they see,
    /// and what needs you only the kinds whose areas they may view.
    /// </param>
    /// <param name="parts">The parts the board's tiles need (ADR 0046); the others are not read and stay null.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The Overview.</returns>
    public async Task<OverviewResponse> BuildAsync(
        string? environment,
        MetricSpan span,
        bool collectors,
        OverviewRows rows,
        CallerAccess access,
        OverviewParts parts,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(span);
        ArgumentNullException.ThrowIfNull(rows);
        ArgumentNullException.ThrowIfNull(access);
        ArgumentNullException.ThrowIfNull(parts);

        var scope = access.Scope;
        var now = clock.GetUtcNow();
        var window = MetricWindow.Card(span, now);
        var query = new ResourceListQuery(
            environment,
            span,
            ResourceHealthFilter.Parse(null)!,
            Search: null,
            Sort: null,
            Cursor: null,
            Limit: int.MaxValue,
            Visible: scope.Visible,
            Blocks: scope.Blocks);
        var chosen = query.Chosen;
        var availabilityFrom = window.End - TimeSpan.FromDays(2 * OverviewAvailability.Days);

        // Only the reads the board's tiles need start (ADR 0046), each within the person's scope (ADR 0047); the
        // others stay null.
        var readingServices = parts.Services ? services.ReadAsync(query, null, cancellationToken) : null;
        // Infrastructure lists containers too; the figures and host trends count only the hosts either way.
        var readingHosts = parts.Hosts
            ? hosts.ReadAsync(query, parts.Infrastructure ? null : HostListBuilder.HostKind, null, cancellationToken)
            : null;
        var readingDatabases = parts.DatabaseList
            ? databases.ReadAsync(query, null, system: false, cancellationToken)
            : null;
        // Ingestion is counted per environment, not per block: a person who sees only some blocks gets none of it.
        var readingCounts = parts.Ingestion && scope.Blocks is null
            ? counts.CountAsync(scope.Narrow(chosen), window.Start, window.End, window.Bucket, cancellationToken)
            : null;
        var readingSpells = parts.Figures
            ? history.ListSpellsAsync(availabilityFrom, window.End, cancellationToken)
            : null;
        var readingAlerts = parts.Figures ? alerts.ListAsync(now, cancellationToken) : null;
        var readingAgents = collectors && parts.Collectors ? agents.ListAsync(cancellationToken) : null;
        var readingJobs = parts.Jobs ? JobsAsync(window, chosen, scope, cancellationToken) : null;
        // What needs you is Inventory's list (ADR 0058, ADR 0082): health is of now, so it takes no window.
        var readingThings = parts.NeedsYou
            ? things.ListAsync(
                chosen,
                null,
                new ThingListFilter(new HashSet<string>(StringComparer.Ordinal), ResourceHealthFilter.Parse(null)!),
                null,
                _allThings,
                access,
                cancellationToken)
            : null;

        await Task.WhenAll(new Task?[]
        {
            readingServices,
            readingHosts,
            readingDatabases,
            readingCounts,
            readingSpells,
            readingAlerts,
            readingAgents,
            readingJobs,
            readingThings,
        }.OfType<Task>());

        var serviceList = readingServices is null ? null : await readingServices;
        var hostList = readingHosts is null ? null : await readingHosts;
        var databaseList = readingDatabases is null ? null : await readingDatabases;
        var jobEntries = readingJobs is null ? null : await readingJobs;

        return new OverviewResponse(
            window.From,
            window.End,
            parts.Figures
                ? await FiguresAsync(
                    window,
                    chosen,
                    scope,
                    serviceList!,
                    hostList!,
                    databaseList!,
                    jobEntries!,
                    readingAlerts!,
                    readingSpells!,
                    cancellationToken)
                : null,
            parts.Activity ? Activity(window, serviceList!) : null,
            readingCounts is null ? null : Ingestion(window, await readingCounts),
            parts.HostTrends ? HostTrends(window, hostList!) : null,
            parts.Pipelines ? OverviewJobs.Pipelines(jobEntries!, window.End, rows.Pipelines) : null,
            readingAgents is null
                ? null
                : [.. (await readingAgents).Select(agent => new CollectorResponse(
                    agent.Name,
                    agent.State,
                    agent.LastSeenAt,
                    agent.Version,
                    null))],
            parts.Databases ? OverviewDatabases.List(databaseList!.Servers, rows.Databases) : null,
            parts.Applications ? Applications(serviceList!, rows.Services) : null,
            parts.Infrastructure ? Infrastructure(hostList!, rows.Hosts) : null,
            readingThings is null ? null : NeedsYou(await readingThings, rows.Things));
    }

    // A first page always answers, so the list is there; an empty one when it is not, as nothing then needs you.
    private static OverviewNeedsYouResponse NeedsYou(ThingListResponse? every, int rows) =>
        OverviewNeedsYou.Of(
            every ?? new ThingListResponse(new(null, null, null, null, null, null), 0, [], null),
            rows);

    // The Services list's first page, as the list answers it, so the tile shows what the list shows (VEY-173).
    private static ServiceListResponse Applications(ServiceListing listing, int rows)
    {
        var page = ResourcePage.Of(listing.Items, null, rows)!;

        return new ServiceListResponse(listing.Header, page.Items, page.Total, page.Next);
    }

    // The Hosts and containers list's first page, as the list answers it (VEY-173).
    private static HostListResponse Infrastructure(HostListing listing, int rows)
    {
        var page = ResourcePage.Of(listing.Items, null, rows)!;

        return new HostListResponse(listing.Header, page.Items, page.Total, page.Next);
    }

    private async Task<OverviewFiguresResponse> FiguresAsync(
        MetricWindow window,
        string? chosen,
        ReadScope scope,
        ServiceListing serviceList,
        HostListing hostList,
        DatabaseListing databaseList,
        List<JobEntry> jobEntries,
        Task<IReadOnlyList<AlertState>> readingAlerts,
        Task<IReadOnlyList<AlertSpell>> readingSpells,
        CancellationToken cancellationToken)
    {
        // Advice never counts against health (ADR 0061): the figure counts, and opens, what needs someone.
        var open = (await readingAlerts)
            .Where(alert => alert.ResolvedAt is null && alert.Severity >= AlertSeverity.Warning)
            .Where(alert => chosen is null || alert.Environment == chosen)
            .Where(alert => scope.SeesBlock(alert.Subject.Kind, alert.Environment, alert.Subject.Name))
            .ToList();

        var checks = uptime is not null && open.Any(alert => alert.Subject.Kind == AlertBlockKind.Check)
            ? await uptime.ListAsync(cancellationToken)
            : [];

        // A red or amber figure opens the worst thing behind it (ADR 0058), worked out from the whole lists, so it is
        // the same whichever tiles the board has and however many rows they show.
        return new OverviewFiguresResponse(
            Services(serviceList),
            new HostsFigureResponse(
                hostList.Header.Online,
                hostList.Header.Known,
                OverviewTargets.SilentHost(hostList.Items)?.ToString()),
            new DatabasesFigureResponse(databaseList.Header.Servers, databaseList.Header.Databases),
            new RequestsFigureResponse(serviceList.Header.Requests, serviceList.Header.RequestsChange),
            new ErrorRatioFigureResponse(
                serviceList.Header.ErrorRatio,
                serviceList.Header.ErrorRatioChange,
                OverviewTargets.MostErrors(serviceList.Items)?.ToString()),
            new OpenAlertsFigureResponse(
                open.Count(alert => alert.Severity == AlertSeverity.Critical),
                open.Count(alert => alert.Severity == AlertSeverity.Warning),
                OverviewTargets.WorstAlert(open, checks)?.ToString()),
            OverviewJobs.Figure([.. jobEntries.Select(entry => entry.Summary).OfType<JobSummary>()]) with
            {
                Thing = OverviewTargets.FailedJob(jobEntries)?.ToString(),
            },
            OverviewAvailability.Figure(
                [
                    .. (await readingSpells).Where(spell =>
                        scope.SeesBlock(spell.Subject.Kind, spell.Environment, spell.Subject.Name)),
                ],
                chosen,
                window.End,
                anyServices: serviceList.Header.Total > 0));
    }

    private static ServicesFigureResponse Services(ServiceListing list) => new(
        list.Header.Healthy,
        list.Header.Total,
        list.Header.Critical,
        list.Header.Warning,
        list.Header.Silent,
        OverviewTargets.WorstService(list.Items)?.ToString());

    private static OverviewSeriesResponse<ActivityPointResponse> Activity(MetricWindow window, ServiceListing list) =>
        new(
            (int)window.Bucket.TotalSeconds,
            [
                .. window.Starts.Select(start => list.Requests.TryGetValue(start, out var requests)
                    ? new ActivityPointResponse(
                        start,
                        (long)Math.Round(requests),
                        (long)Math.Round(list.Errors.GetValueOrDefault(start)))
                    : new ActivityPointResponse(start, null, null)),
            ]);

    private static OverviewSeriesResponse<IngestionPointResponse> Ingestion(
        MetricWindow window,
        IReadOnlyList<IngestCount> counts)
    {
        var byStep = counts.ToLookup(count => count.Start);

        long Of(DateTimeOffset start, IngestSignal signal) =>
            byStep[start].Where(count => count.Signal == signal).Sum(count => count.Count);

        return new(
            (int)window.Bucket.TotalSeconds,
            [
                .. window.Starts.Select(start => new IngestionPointResponse(
                    start,
                    Of(start, IngestSignal.Logs),
                    Of(start, IngestSignal.Spans),
                    Of(start, IngestSignal.Points))),
            ]);
    }

    private static OverviewSeriesResponse<HostTrendPointResponse> HostTrends(MetricWindow window, HostListing list)
    {
        static double? At(IReadOnlyDictionary<DateTimeOffset, double> values, DateTimeOffset start) =>
            values.TryGetValue(start, out var value) && double.IsFinite(value) ? value : null;

        return new(
            (int)window.Bucket.TotalSeconds,
            [
                .. window.Starts.Select(start => new HostTrendPointResponse(
                    start,
                    At(list.Cpu, start),
                    At(list.Memory, start),
                    At(list.Disk, start))),
            ]);
    }

    // Every job with runs in the window, of every source, and the SQL Server Agent jobs that run at its end. The jobs
    // SQL Server set up for itself are left out, as the Jobs tab leaves them out (VEY-66).
    private async Task<List<JobEntry>> JobsAsync(
        MetricWindow window,
        string? environment,
        ReadScope scope,
        CancellationToken cancellationToken)
    {
        var summarizing = jobs.SummarizeAsync(
            new JobQuery(
                window.From,
                window.End,
                environment,
                Environments: scope.Visible,
                Blocks: scope.Blocks),
            cancellationToken);
        var reading = _running.ReadAsync(environment, scope.Visible, scope.Blocks, window.End, cancellationToken);

        await Task.WhenAll(summarizing, reading);

        return JobListing.Keep(
            JobListing.Merge(await summarizing, await reading, search: null),
            system: false,
            JobStatusFilter.All);
    }
}
