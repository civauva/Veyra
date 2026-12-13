using Veyra.Core.Agents;
using Veyra.Core.Alerts;
using Veyra.Core.Metrics;
using Veyra.Core.Security;
using Veyra.Core.Things;
using Veyra.Core.Uptime;
using Veyra.Query.Home;
using Veyra.Query.Overview.Headline.Api;
using Veyra.Query.Resources;
using Veyra.Query.Things;
using Veyra.Query.Things.Api;

namespace Veyra.Query.Overview.Headline;

/// <summary>
/// Builds the opening of the Overview (ADR 0081) from what the modules already know: the things and their health,
/// the open alerts and incidents, the agents, the disks' forecasts, and the checks' certificates. Everything is read
/// for the person asking, in their scope (ADR 0047).
/// </summary>
/// <param name="things">The things watched and their health.</param>
/// <param name="alerts">The alerts, open and recently resolved.</param>
/// <param name="metrics">The metric store, for the disks' forecasts.</param>
/// <param name="clock">The clock.</param>
/// <param name="incidents">The incidents, for grouping and who is on them; null without the Alerting module.</param>
/// <param name="uptime">The checks, for their certificates; null without the Uptime module.</param>
/// <param name="agents">The agents, for the trust line; null without the Agents module.</param>
internal sealed class HeadlineBuilder(
    ThingReader things,
    IAlertStates alerts,
    IMetricSearch metrics,
    TimeProvider clock,
    IIncidentReader? incidents = null,
    IUptimeHealth? uptime = null,
    IAgentStatuses? agents = null)
{
    /// <summary>The most problems drawn as cards; the rest are one row.</summary>
    public const int Cards = 2;

    /// <summary>The most things the ring draws, the worst first; its counts still hold every thing.</summary>
    public const int RingMost = 120;

    /// <summary>How far back the changes go at most, whatever the last look.</summary>
    public static readonly TimeSpan LongestSince = TimeSpan.FromDays(1);

    // Every thing, not a page of them: the ring and the trust line count them all.
    private const int _allThings = 10_000;

    // The things of the first problems beyond the cards that the row names.
    private const int _restNamed = 3;

    private readonly HomeMetricsOutlook _disks = new(metrics);

    /// <summary>Builds the headline.</summary>
    /// <param name="environment">The environment; every one the person sees when null.</param>
    /// <param name="since">The person's last look; a day ago at most, and a day ago when they never looked.</param>
    /// <param name="advanced">Whether the Advanced view asks: it adds the changes and more of what is coming.</param>
    /// <param name="access">The person's access.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The headline.</returns>
    public async Task<HeadlineResponse> BuildAsync(
        string? environment,
        DateTimeOffset? since,
        bool advanced,
        CallerAccess access,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(access);

        var now = clock.GetUtcNow();
        var start = since is { } last && last > now - LongestSince && last <= now ? last : now - LongestSince;
        var scope = access.Scope;
        var requested = string.IsNullOrWhiteSpace(environment) ? null : environment.Trim();

        var listed = await things.ListAsync(
            requested,
            null,
            new ThingListFilter(new HashSet<string>(StringComparer.Ordinal), ResourceHealthFilter.Parse(null)!),
            null,
            _allThings,
            access,
            cancellationToken);
        var watched = listed?.Items ?? [];

        // The list holds the worst things first, so every unhealthy or silent thing is in it; the total counts them all.
        var total = Math.Max(listed?.Total ?? 0, watched.Count);

        // The reads that do not depend on one another run at once: the headline is read every 30 seconds.
        var alertsRead = alerts.ListAsync(start, cancellationToken);
        var membersRead = incidents is null
            ? Task.FromResult<IReadOnlyDictionary<Guid, Guid>>(new Dictionary<Guid, Guid>())
            : incidents.ListOpenMembersAsync(cancellationToken);

        // Coming up names a certificate only to those who open the checks, and a disk only to those who open the
        // metrics (ADR 0047), as their tiles would.
        var checksRead = uptime is null || !access.May(AccessArea.Uptime, AreaLevel.View)
            ? Task.FromResult<IReadOnlyList<CheckHealth>>([])
            : uptime.ListAsync(cancellationToken);
        var disksRead = access.May(AccessArea.Metrics, AreaLevel.View)
            ? _disks.DisksAsync(requested, scope.Visible, scope.Blocks, now, cancellationToken)
            : Task.FromResult<IReadOnlyList<HomeDiskResponse>>([]);
        var agentsRead = agents is null || scope.IsLimited
            ? Task.FromResult<IReadOnlyList<AgentStatus>?>(null)
            : CountedAgentsAsync(agents, cancellationToken);

        await Task.WhenAll(alertsRead, membersRead, checksRead, disksRead, agentsRead);

        // Open alerts and those resolved since the last look, of the blocks and environments the person sees.
        var known = (await alertsRead)
            .Where(alert => scope.SeesBlock(alert.Subject.Kind, alert.Environment, alert.Subject.Name)
                && (requested is null || alert.Environment == requested))
            .ToList();
        var open = known.Where(alert => alert.ResolvedAt is null).ToList();

        var members = await membersRead;
        var states = await IncidentsAsync(open, members, cancellationToken);
        var problems = HeadlineProblems.Group(open, members, states);

        var checks = await checksRead;
        var seenChecks = checks
            .Where(check => scope.SeesBlock(AlertBlockKind.Check, check.Environment, check.Name)
                && (requested is null || check.Environment == requested))
            .ToList();

        var silent = watched.Count(thing => thing.Silent);
        var quiet = watched
            .Where(thing => thing.Silent && thing.LastSeen is not null)
            .Select(thing => new QuietThing(thing.Kind, thing.Name, thing.LastSeen!.Value, thing.Id))
            .ToList();

        return new HeadlineResponse(
            now,
            start,
            HeadlineWords.Verdict(total, silent, problems),
            Ring(watched, total),
            Trust(watched, total, await agentsRead),
            [.. problems.Take(Cards).Select(problem => Card(problem, states, checks))],
            Rest(problems.Skip(Cards).ToList()),
            advanced ? HeadlineChanges.Since(known, quiet, start, now) : null,
            HeadlineComing.Of(await disksRead, seenChecks, open, now, advanced ? 6 : 2));
    }

    private static async Task<IReadOnlyList<AgentStatus>?> CountedAgentsAsync(
        IAgentStatuses agents,
        CancellationToken cancellationToken) =>
        await agents.ListAsync(cancellationToken);

    // Who is on each open incident a problem is in.
    private async Task<Dictionary<Guid, IncidentState>> IncidentsAsync(
        List<AlertState> open,
        IReadOnlyDictionary<Guid, Guid> members,
        CancellationToken cancellationToken)
    {
        var found = new Dictionary<Guid, IncidentState>();

        if (incidents is null)
        {
            return found;
        }

        var ids = open
            .Select(alert => members.GetValueOrDefault(alert.Id))
            .Where(id => id != Guid.Empty)
            .Distinct()
            .ToList();

        // Read together, so an alert storm with many incidents costs one wait, not one per incident.
        var read = await Task.WhenAll(ids.Select(id => incidents.GetAsync(id, cancellationToken)));

        foreach (var incident in read)
        {
            if (incident is not null)
            {
                found[incident.Id] = incident;
            }
        }

        return found;
    }

    // Agents belong to the installation, so only those who see everything count them (ADR 0047): the caller reads
    // them for those alone.
    private static HeadlineTrustResponse Trust(
        IReadOnlyList<ThingListItemResponse> watched,
        int total,
        IReadOnlyList<AgentStatus>? counted)
    {
        var newest = watched.Where(thing => thing.LastSeen is not null).Select(thing => thing.LastSeen).Max();

        return new HeadlineTrustResponse(
            total - watched.Count(thing => thing.Silent),
            total,
            newest,
            counted?.Count(agent => agent.State == "Online"),
            counted?.Count);
    }

    // Every unhealthy and silent thing is in the list, worst first; the healthy ones it leaves out are counted from
    // the total.
    private static HeadlineRingResponse Ring(IReadOnlyList<ThingListItemResponse> watched, int total)
    {
        var warning = watched.Count(thing => !thing.Silent && thing.Health == ThingAreas.Warning);
        var critical = watched.Count(thing => !thing.Silent && thing.Health == ThingAreas.Critical);
        var silent = watched.Count(thing => thing.Silent);

        return new(total, total - warning - critical - silent, warning, critical, silent, [.. watched.Take(RingMost)]);
    }

    private static HeadlineProblemResponse Card(
        HeadlineProblem problem,
        Dictionary<Guid, IncidentState> states,
        IReadOnlyList<CheckHealth> checks)
    {
        var incident = problem.IncidentId is { } id ? states.GetValueOrDefault(id) : null;

        return new HeadlineProblemResponse(
            HomeSnapshotBuilder.Response(problem.Lead, null, problem.IncidentId, checks),
            problem.IncidentId,
            incident?.Key,
            problem.Alerts.Count,
            problem.Others,
            problem.AcknowledgedBy,
            problem.AcknowledgedAt);
    }

    private static HeadlineRestResponse Rest(List<HeadlineProblem> rest) =>
        new(
            rest.Count,
            rest.Count(problem => problem.Level == AlertSeverity.Critical),
            rest.Count(problem => problem.Level == AlertSeverity.Warning),
            [.. rest.Select(problem => problem.Lead.Subject.Name).Distinct(StringComparer.Ordinal).Take(_restNamed)]);
}
