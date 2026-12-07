using Microsoft.Extensions.Options;
using Veyra.Core.Advice;
using Veyra.Core.Alerts;
using Veyra.Core.Jobs;
using Veyra.Core.Metrics;
using Veyra.Core.Security;
using Veyra.Core.Things;
using Veyra.Core.Uptime;
using Veyra.Query.Incidents;
using Veyra.Query.Jobs;
using Veyra.Query.Jobs.Api;
using Veyra.Query.Metrics;
using Veyra.Query.Resources;
using Veyra.Query.Things.Api;

namespace Veyra.Query.Things;

/// <summary>
/// Reads things for the menu, Inventory, and a thing's page (ADR 0058): a thing's row and strip of areas, the counts per
/// kind, every thing worst first, and the states of the pins. Every read keeps to what the person sees (ADR 0047).
/// </summary>
/// <remarks>
/// A thing's health is that of its open alerts only, as on the lists (ADR 0007). The counts read the same inventory as
/// the lists, through the same filters, so they equal the lists' totals; the inventory is one shared read of every
/// block (VEY-172), and the jobs are added up in the database (ADR 0027), so the counts cost no more than the lists'
/// headers.
/// </remarks>
/// <param name="alerts">The alerts, for health.</param>
/// <param name="search">The stored metrics, for the inventory of services, hosts, containers, and database servers.</param>
/// <param name="jobs">Builds the Jobs list, for its count.</param>
/// <param name="clock">The clock that decides what now is.</param>
/// <param name="options">The Query settings, for when a thing is silent.</param>
/// <param name="uptime">The uptime checks; null when the Uptime module is not part of the host.</param>
/// <param name="advice">
/// Counts a thing's rows of the Advice list (ADR 0067) for its strip; null when the Alerting module is not part of the
/// host.
/// </param>
internal sealed class ThingReader(
    IAlertStates alerts,
    IMetricSearch search,
    JobsBuilder jobs,
    TimeProvider clock,
    IOptionsMonitor<QueryOptions> options,
    IUptimeHealth? uptime = null,
    IAdviceCounts? advice = null)
{
    /// <summary>The most things one request for states may name: the menu's pins, with room to spare.</summary>
    public const int MaxStates = 20;

    private static readonly AlertBlockKind[] _inventory =
        [AlertBlockKind.Service, AlertBlockKind.Host, AlertBlockKind.Database, AlertBlockKind.Container];

    /// <summary>
    /// Whether an ID's name can name a thing of its kind: a job's must be a job ID as the Jobs list gives it, a
    /// check's a check's ID. Any name can name the other kinds.
    /// </summary>
    /// <param name="id">The thing.</param>
    /// <returns>Whether it can.</returns>
    public static bool IsWellFormed(ThingId id)
    {
        ArgumentNullException.ThrowIfNull(id);

        return id.Kind switch
        {
            ThingKinds.Job => JobIds.TryDecode(id.Name, out _),
            ThingKinds.Check => Guid.TryParse(id.Name, out _),
            _ => true,
        };
    }

    /// <summary>
    /// Reads a thing's row and strip of areas, with its Advice area (ADR 0067) when it has rows of the Advice list the
    /// person may see.
    /// </summary>
    /// <param name="id">The thing. A job's or check's environment may be empty, since its name holds it.</param>
    /// <param name="access">The person's access: what they see, and the areas of the Advice list's sources.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The summary, or null when the thing is not one the person sees, or no such job or check exists.</returns>
    public async Task<ThingSummaryResponse?> SummaryAsync(
        ThingId id,
        CallerAccess access,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(id);
        ArgumentNullException.ThrowIfNull(access);

        var scope = access.Scope;
        var checks = id.Kind == ThingKinds.Check ? await ChecksAsync(cancellationToken) : [];

        if (Resolve(id, checks) is not { } target || !Sees(target, scope))
        {
            return null;
        }

        // The thing's advice is counted beside its alerts; both name it as its page does, its environment filled in.
        var counting = advice is null
            ? Task.FromResult(0)
            : advice.CountAsync(target.Id, access, cancellationToken);
        var open = ThingAlerts.Of(target, await alerts.ListAsync(clock.GetUtcNow(), cancellationToken), scope);
        var areas = ThingAreas.WithAdvice(
            ThingAreas.Rank(
                id.Kind,
                target.Engine,
                [.. open.Select(alert => new ThingAlert(alert.Rule, alert.Severity))]),
            await counting);

        return new ThingSummaryResponse(
            id.Kind,
            id.Name,
            target.Environment,
            ThingAreas.HealthOfThing(open.Select(alert => alert.Severity)),
            open.Count(alert => alert.Severity == AlertSeverity.Critical),
            open.Count(alert => alert.Severity == AlertSeverity.Warning),
            [.. areas.Select(area => new ThingAreaResponse(area.Area, area.Health, area.Alerts))]);
    }

    /// <summary>Reads the health of some things, for the dots of the menu's pins.</summary>
    /// <param name="ids">The things, each well formed (<see cref="IsWellFormed"/>).</param>
    /// <param name="access">The person's access: the areas they may read, and what they see.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>
    /// The things in the order asked, without those of an area the person may not view, those they do not see, and
    /// jobs or checks that do not exist.
    /// </returns>
    public async Task<IReadOnlyList<ThingStateResponse>> StatesAsync(
        IReadOnlyList<ThingId> ids,
        CallerAccess access,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(ids);
        ArgumentNullException.ThrowIfNull(access);

        var readable = ids.Where(id => ThingAccess.Reads(access, id.Kind)).ToList();

        if (readable.Count == 0)
        {
            return [];
        }

        var checks = readable.Any(id => id.Kind == ThingKinds.Check) ? await ChecksAsync(cancellationToken) : [];
        var open = (await alerts.ListAsync(clock.GetUtcNow(), cancellationToken))
            .Where(alert => alert.ResolvedAt is null)
            .ToList();
        var scope = access.Scope;
        var states = new List<ThingStateResponse>();

        foreach (var id in readable)
        {
            if (Resolve(id, checks) is not { } target || !Sees(target, scope))
            {
                continue;
            }

            var health = ThingAreas.HealthOfThing(
                ThingAlerts.Of(target, open, scope).Select(alert => alert.Severity));

            states.Add(new ThingStateResponse(id.ToString(), health));
        }

        return states;
    }

    /// <summary>Counts the things of each kind the person sees.</summary>
    /// <param name="environment">The environment; every one the person sees when null or blank.</param>
    /// <param name="access">The person's access: the areas they may read, and what they see.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The counts; null for a kind whose area the person may not view.</returns>
    public async Task<ThingCountsResponse> CountAsync(
        string? environment,
        CallerAccess access,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(access);

        var now = clock.GetUtcNow();
        var scope = access.Scope;
        var span = new MetricSpan(null);
        var metrics = ThingAccess.Reads(access, ThingKinds.Service);
        var databases = ThingAccess.Reads(access, ThingKinds.Database);
        var readsJobs = ThingAccess.Reads(access, ThingKinds.Job);
        var readsChecks = ThingAccess.Reads(access, ThingKinds.Check);

        // The lists' inventory ends where their default window ends, so a block that just arrived counts as they do.
        var listing = metrics || databases
            ? search.ListBlocksAsync(_inventory, MetricWindow.Card(span, now).End, cancellationToken)
            : Task.FromResult<IReadOnlyList<MetricBlockSeen>>([]);
        var listingJobs = readsJobs
            ? jobs.ListAsync(
                span.Resolve(now)!,
                environment,
                null,
                null,
                JobStatusFilter.All,
                false,
                scope,
                cancellationToken)
            : null;
        var listingChecks = readsChecks
            ? ChecksAsync(cancellationToken)
            : Task.FromResult<IReadOnlyList<CheckHealth>>([]);

        // The open job alerts name the jobs Inventory lists beside the Jobs list's, so the counts read them too.
        var reading = readsJobs
            ? alerts.ListAsync(now, cancellationToken)
            : Task.FromResult<IReadOnlyList<AlertState>>([]);

        await Task.WhenAll(listing, listingJobs ?? Task.CompletedTask, listingChecks, reading);

        var query = new ResourceListQuery(
            environment,
            span,
            ResourceHealthFilter.Parse(null)!,
            null,
            null,
            null,
            1,
            scope.Visible,
            scope.Blocks);
        var seen = HostListBuilder.Seen(await listing, query);
        var narrowed = scope.Narrow(environment);

        return new ThingCountsResponse(
            metrics ? ServiceListBuilder.Listed(seen, query, null).Count() : null,
            databases ? DatabaseListBuilder.Servers(seen, query, null).Count() : null,
            metrics ? HostListBuilder.Hosts(seen, query).Count() : null,
            metrics ? HostListBuilder.Containers(seen, query).Count() : null,
            listingJobs is null
                ? null
                : JobCandidates(await listingJobs, await reading, environment, query, scope).Count,
            readsChecks
                ? (await listingChecks).Count(check =>
                    (narrowed is null || narrowed.Contains(check.Environment))
                    && scope.SeesBlock(AlertBlockKind.Check, check.Environment, check.Name))
                : null);
    }

    /// <summary>
    /// Reads one page of every thing the person sees, worst first (ADR 0058), from the same sources as the lists and
    /// the counts, so Inventory holds what each kind's list holds.
    /// </summary>
    /// <param name="environment">The environment; every one the person sees when null or blank.</param>
    /// <param name="text">Text a thing's name must hold, in any case; null for every thing.</param>
    /// <param name="filter">The kind and health chips.</param>
    /// <param name="cursor">The cursor of the previous page; null for the first.</param>
    /// <param name="limit">The most things on the page.</param>
    /// <param name="access">The person's access: the areas they may read, and what they see.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The page, or null when the cursor is not one Veyra issued.</returns>
    public async Task<ThingListResponse?> ListAsync(
        string? environment,
        string? text,
        ThingListFilter filter,
        string? cursor,
        int limit,
        CallerAccess access,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(filter);
        ArgumentNullException.ThrowIfNull(access);

        var now = clock.GetUtcNow();
        var scope = access.Scope;
        var span = new MetricSpan(null);
        var readable = ThingKinds.All.Where(kind => ThingAccess.Reads(access, kind)).ToHashSet(StringComparer.Ordinal);
        var blocks = readable.Overlaps([ThingKinds.Service, ThingKinds.Host, ThingKinds.Container, ThingKinds.Database]);

        var listing = blocks
            ? search.ListBlocksAsync(_inventory, MetricWindow.Card(span, now).End, cancellationToken)
            : Task.FromResult<IReadOnlyList<MetricBlockSeen>>([]);
        var listingJobs = readable.Contains(ThingKinds.Job)
            ? jobs.ListAsync(
                span.Resolve(now)!,
                environment,
                null,
                null,
                JobStatusFilter.All,
                false,
                scope,
                cancellationToken)
            : null;
        var listingChecks = readable.Contains(ThingKinds.Check)
            ? ChecksAsync(cancellationToken)
            : Task.FromResult<IReadOnlyList<CheckHealth>>([]);
        var reading = alerts.ListAsync(now, cancellationToken);

        await Task.WhenAll(listing, listingJobs ?? Task.CompletedTask, listingChecks, reading);

        var query = new ResourceListQuery(
            environment,
            span,
            ResourceHealthFilter.Parse(null)!,
            text,
            null,
            null,
            1,
            scope.Visible,
            scope.Blocks);
        var seen = HostListBuilder.Seen(await listing, query);
        var hostsSilentSince = now - options.CurrentValue.SilentAfterHosts;
        var servicesSilentSince = now - options.CurrentValue.SilentAfterServices;
        var candidates = new List<ThingCandidate>();

        candidates.AddRange(ServiceListBuilder.Listed(seen, query, null).Select(block => new ThingCandidate(
            ThingTarget.Block(new ThingId(ThingKinds.Service, block.Environment ?? "", block.Block.Name)),
            block.Block.Name,
            null,
            block.LastSeen < servicesSilentSince,
            block.LastSeen)));

        candidates.AddRange(HostListBuilder.Hosts(seen, query).Select(group =>
        {
            var newest = group.MaxBy(block => block.LastSeen)!;

            return new ThingCandidate(
                ThingTarget.Block(new ThingId(ThingKinds.Host, "", group.Key)),
                group.Key,
                HostView.OsName(newest.ResourceAttributes),
                newest.LastSeen < hostsSilentSince,
                newest.LastSeen);
        }));

        // A container's alerts name its host in their part (ADR 0018), so two containers of one name stay apart.
        candidates.AddRange(HostListBuilder.Containers(seen, query).Select(group =>
        {
            var lastSeen = group.Max(block => block.LastSeen);
            var id = new ThingId(
                ThingKinds.Container,
                "",
                group.Key.Host is null ? group.Key.Name : $"{group.Key.Host}/{group.Key.Name}");

            return new ThingCandidate(
                ThingTarget.Block(id),
                group.Key.Name,
                group.Key.Host,
                lastSeen < hostsSilentSince,
                lastSeen);
        }));

        candidates.AddRange(DatabaseListBuilder.Servers(seen, query, null).Select(group =>
        {
            var lastSeen = group.Max(block => block.LastSeen);

            return new ThingCandidate(
                ThingTarget.Block(new ThingId(ThingKinds.Database, "", group.Key.Name)),
                group.Key.Server ?? group.Key.Name,
                group.Key.Engine,
                lastSeen < hostsSilentSince,
                lastSeen);
        }));

        if (listingJobs is not null)
        {
            candidates.AddRange(JobCandidates(await listingJobs, await reading, environment, query, scope));
        }

        var narrowed = scope.Narrow(environment);
        var checks = await listingChecks;

        foreach (var check in checks.Where(check =>
            (narrowed is null || narrowed.Contains(check.Environment))
            && scope.SeesBlock(AlertBlockKind.Check, check.Environment, check.Name)
            && query.Matches(check.Name)))
        {
            if (Resolve(new ThingId(ThingKinds.Check, check.Environment, check.Id.ToString()), checks) is { } target)
            {
                candidates.Add(new ThingCandidate(target, check.Name, check.Target, false, null));
            }
        }

        return ThingList.Page(candidates, await reading, scope, filter, readable, cursor, limit);
    }

    // The jobs Inventory lists and counts alike: those of the Jobs list that hold the search, and those of open job
    // alerts that the list left out (ADR 0059).
    private static List<ThingCandidate> JobCandidates(
        JobListResponse listed,
        IReadOnlyList<AlertState> alerts,
        string? environment,
        ResourceListQuery query,
        ReadScope scope)
    {
        var candidates = new List<ThingCandidate>();

        foreach (var job in listed.Items.Where(job => query.Matches(job.Name)))
        {
            if (Resolve(new ThingId(ThingKinds.Job, job.Environment ?? "", job.Id), []) is { } target)
            {
                // A SQL Server Agent job runs on an engine and server; the server is the word a person knows.
                var on = job.Block.Kind == "database" ? job.Block.Name.Split(' ', 2)[^1] : job.Block.Name;

                candidates.Add(new ThingCandidate(target, job.Name, on, false, job.LastRun?.StartedAt));
            }
        }

        candidates.AddRange(AlertedJobs(alerts, candidates, environment, query, scope));

        return candidates;
    }

    // The jobs of open job alerts that the list of runs left out (ADR 0059): a nightly job that failed longer ago than
    // the list reads stays listed while its alert is open. Each is named by its alert's block and part, as an incident
    // reads it, within the environment, the search, and what the person sees, as the Jobs list keeps its jobs.
    private static IEnumerable<ThingCandidate> AlertedJobs(
        IReadOnlyList<AlertState> alerts,
        IReadOnlyList<ThingCandidate> candidates,
        string? environment,
        ResourceListQuery query,
        ReadScope scope)
    {
        var listed = candidates.Select(candidate => candidate.Target.Id).ToHashSet();
        var requested = string.IsNullOrWhiteSpace(environment) ? null : environment.Trim();

        foreach (var alert in alerts.Where(alert => alert.ResolvedAt is null))
        {
            if (IncidentPaths.JobOf(alert) is not { } job
                || (requested is not null && job.Environment is not null && job.Environment != requested)
                || (scope.Environments is { } visible && (job.Environment is null || !visible.Contains(job.Environment)))
                || !scope.SeesBlock(alert.Subject.Kind, alert.Environment, alert.Subject.Name)
                || !query.Matches(job.Name))
            {
                continue;
            }

            if (Resolve(new ThingId(ThingKinds.Job, job.Environment ?? "", JobIds.Encode(job)), []) is { } target
                && listed.Add(target.Id))
            {
                // A SQL Server Agent job runs on an engine and server; the server is the word a person knows.
                var on = job.Block.Kind == AlertBlockKind.Database ? job.Block.Name.Split(' ', 2)[^1] : job.Block.Name;

                yield return new ThingCandidate(target, job.Name, on, false, null);
            }
        }
    }

    // A job's or check's block, from its ID; a job's or check's environment must be its own, or empty. Null when the
    // ID names no job, or no check exists with it.
    private static ThingTarget? Resolve(ThingId id, IReadOnlyList<CheckHealth> checks)
    {
        switch (id.Kind)
        {
            case ThingKinds.Job:
                if (!JobIds.TryDecode(id.Name, out var job) || !Within(id, job.Environment))
                {
                    return null;
                }

                return new ThingTarget(
                    id with { Environment = job.Environment ?? "" },
                    job.Block.Kind,
                    job.Block.Name,
                    job.Environment,
                    job.Name,
                    ByEnvironment: true);

            case ThingKinds.Check:
                if (!Guid.TryParse(id.Name, out var checkId)
                    || checks.FirstOrDefault(one => one.Id == checkId) is not { } check
                    || !Within(id, check.Environment))
                {
                    return null;
                }

                return new ThingTarget(
                    id with { Environment = check.Environment },
                    AlertBlockKind.Check,
                    check.Name,
                    check.Environment,
                    null,
                    ByEnvironment: true);

            default:
                return ThingTarget.Block(id);
        }
    }

    private static bool Within(ThingId id, string? environment) =>
        id.Environment.Length == 0 || id.Environment == (environment ?? "");

    // Whether the person sees the thing's block, as its list and its page decide it.
    private static bool Sees(ThingTarget target, ReadScope scope) =>
        scope.SeesBlock(target.Kind, target.Environment, target.Name);

    private async Task<IReadOnlyList<CheckHealth>> ChecksAsync(CancellationToken cancellationToken) =>
        uptime is null ? [] : await uptime.ListAsync(cancellationToken);
}
