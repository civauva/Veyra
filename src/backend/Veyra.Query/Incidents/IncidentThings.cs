using Veyra.Core.Alerts;
using Veyra.Core.Things;
using Veyra.Core.Topology;
using Veyra.Core.Uptime;
using Veyra.Query.Incidents.Api;
using Veyra.Query.Things;
using Veyra.Query.Topology;

namespace Veyra.Query.Incidents;

/// <summary>
/// The things of an incident's strip (ADR 0058): one per block its alerts are about, each with the area its leading
/// alert is about and its state, the likely cause first. Pure; tested without a database.
/// </summary>
/// <remarks>
/// <para>
/// The likely cause is chosen from what ADR 0026 and ADR 0043 already know, so it can be said in one sentence:
/// </para>
/// <list type="number">
/// <item>
/// The thing the most other things of the incident depend on, directly or through each other: a host they run on
/// (the links of ADR 0026), or a service or database server they call (the counted calls of ADR 0043). Ties go to the
/// thing whose alert opened first.
/// </item>
/// <item>When no thing depends on another, the thing whose alert opened first.</item>
/// </list>
/// <para>
/// The rest follow the cause: those the most others depend on, then the worst, then the first to open, so the strip
/// reads the way the trouble spreads.
/// </para>
/// </remarks>
internal static class IncidentThings
{
    /// <summary>The reason when the most other things depend on the cause.</summary>
    public const string DependedOn = "depended-on";

    /// <summary>The reason when no thing depends on another, and the cause's alert opened first.</summary>
    public const string FirstAlert = "first-alert";

    /// <summary>A thing runs on the cause, which is a host.</summary>
    public const string RunsOn = "runs-on";

    /// <summary>A service calls the cause.</summary>
    public const string Calls = "calls";

    /// <summary>A thing depends on the cause through another thing of the incident.</summary>
    public const string Through = "through";

    /// <summary>Lists an incident's things, the likely cause first.</summary>
    /// <param name="incident">The incident, with the alerts the person sees.</param>
    /// <param name="links">Which blocks run on which hosts.</param>
    /// <param name="calls">The calls counted over the incident's window, of its environment.</param>
    /// <param name="checks">The uptime checks, which name a check by its ID.</param>
    /// <param name="opens">Whether the person may view the area of a kind of thing (ADR 0047).</param>
    /// <returns>Why the first thing is the cause, and the things.</returns>
    public static IncidentThingList Of(
        IncidentState incident,
        IReadOnlyList<BlockLink> links,
        IReadOnlyList<CallCount> calls,
        IReadOnlyList<CheckHealth> checks,
        Func<string, bool> opens)
    {
        ArgumentNullException.ThrowIfNull(incident);
        ArgumentNullException.ThrowIfNull(links);
        ArgumentNullException.ThrowIfNull(calls);
        ArgumentNullException.ThrowIfNull(checks);
        ArgumentNullException.ThrowIfNull(opens);

        // GroupBy keeps the order in which each block first appears, which is the order its alerts joined.
        var blocks = incident.Alerts
            .GroupBy(alert => IncidentComponents.Whole(alert.Subject))
            .Select(group => new Block(group.Key, [.. group]))
            .ToList();

        if (blocks.Count == 0)
        {
            return new IncidentThingList(FirstAlert, []);
        }

        var direct = Direct(blocks, incident.Environment, links, calls);
        var reach = Reach(direct);
        var dependedOnBy = blocks
            .Select((_, target) => Enumerable.Range(0, blocks.Count).Count(from => from != target && reach[from].Contains(target)))
            .ToArray();
        var depended = dependedOnBy.Max() > 0;
        var cause = Enumerable.Range(0, blocks.Count)
            .OrderByDescending(index => depended ? dependedOnBy[index] : 0)
            .ThenBy(index => blocks[index].OpenedAt)
            .ThenByDescending(index => blocks[index].Worst)
            .First();

        var ordered = Enumerable.Range(0, blocks.Count)
            .OrderByDescending(index => index == cause)
            .ThenByDescending(index => dependedOnBy[index])
            .ThenBy(index => Order(blocks[index].Health))
            .ThenBy(index => blocks[index].OpenedAt);

        var things = ordered
            .Select(index =>
            {
                var via = index == cause
                    ? null
                    : direct[index].GetValueOrDefault(cause) ?? (reach[index].Contains(cause) ? Through : null);

                return Describe(blocks[index], incident, checks, opens, index == cause, via, dependedOnBy[index]);
            })
            .ToList();

        return new IncidentThingList(depended ? DependedOn : FirstAlert, things);
    }

    // What each thing depends on directly, by index: the relation to each.
    private static List<Dictionary<int, string>> Direct(
        IReadOnlyList<Block> blocks,
        string? environment,
        IReadOnlyList<BlockLink> links,
        IReadOnlyList<CallCount> calls)
    {
        return
        [
            .. blocks.Select((from, index) =>
            {
                var relations = new Dictionary<int, string>();

                for (var to = 0; to < blocks.Count; to++)
                {
                    if (to == index)
                    {
                        continue;
                    }

                    if (RunsOnHost(from.Subject, blocks[to].Subject, environment, links))
                    {
                        relations[to] = RunsOn;
                    }
                    else if (Called(from.Subject, blocks[to].Subject, calls))
                    {
                        relations[to] = Calls;
                    }
                }

                return relations;
            }),
        ];
    }

    // What each thing depends on, directly or through others: the incidents are a few things, so a walk from each is
    // cheap.
    private static List<HashSet<int>> Reach(List<Dictionary<int, string>> direct)
    {
        return
        [
            .. direct.Select((_, start) =>
            {
                var seen = new HashSet<int>();
                var next = new Queue<int>(direct[start].Keys);

                while (next.TryDequeue(out var index))
                {
                    if (index != start && seen.Add(index))
                    {
                        foreach (var further in direct[index].Keys)
                        {
                            next.Enqueue(further);
                        }
                    }
                }

                return seen;
            }),
        ];
    }

    private static bool RunsOnHost(
        AlertSubject block,
        AlertSubject host,
        string? environment,
        IReadOnlyList<BlockLink> links) =>
        host.Kind == AlertBlockKind.Host
        && block.Kind != AlertBlockKind.Host
        && BlockLinks.HostsOf(block, environment, links).Contains(host.Name, StringComparer.OrdinalIgnoreCase);

    // Whether a service called the target in the window: another service by its name, or as the host of its HTTP
    // calls; a database server by its server, as the topology matches them (ADR 0043).
    private static bool Called(AlertSubject caller, AlertSubject target, IReadOnlyList<CallCount> calls)
    {
        if (caller.Kind != AlertBlockKind.Service)
        {
            return false;
        }

        return calls
            .Where(call => call.Calls > 0 && string.Equals(call.Service, caller.Name, StringComparison.OrdinalIgnoreCase))
            .Any(call => (target.Kind, call.Kind) switch
            {
                (AlertBlockKind.Service, CallTargetKind.Service) =>
                    string.Equals(call.Target, target.Name, StringComparison.OrdinalIgnoreCase),
                (AlertBlockKind.Service, CallTargetKind.Http) => HostNames.NamesService(call.Target, target.Name),
                (AlertBlockKind.Database, CallTargetKind.Database) =>
                    ServerOf(target.Name).Length > 0 && HostNames.Same(ServerOf(call.Target), ServerOf(target.Name)),
                _ => false,
            });
    }

    // The server of a database's "system server", or of a database server's "engine server".
    private static string ServerOf(string name) => name.Split(' ', 2).ElementAtOrDefault(1) ?? "";

    private static IncidentThingResponse Describe(
        Block block,
        IncidentState incident,
        IReadOnlyList<CheckHealth> checks,
        Func<string, bool> opens,
        bool cause,
        string? via,
        int dependedOnBy)
    {
        var kind = ThingOfAlert.KindOf(block.Subject.Kind);
        var leading = block.Leading;
        var id = ThingOfAlert.IdOf(leading, checks);
        var engine = kind == ThingKinds.Database ? block.Subject.Name.Split(' ', 2)[0] : null;
        var label = kind == ThingKinds.Database ? ServerOf(block.Subject.Name) : block.Subject.Name;

        return new IncidentThingResponse(
            id?.ToString(),
            kind,
            block.Subject.Name,
            label.Length > 0 ? label : block.Subject.Name,
            ThingAreas.AreaOf(kind, engine, leading.Rule),
            block.Health,
            block.Open.Count,
            leading.Id,
            leading.Rule,
            leading.Severity,
            leading.Value,
            leading.Threshold,
            block.OpenedAt,
            cause,
            via,
            dependedOnBy,
            id is not null && opens(kind));
    }

    // Worst first.
    private static int Order(string health) => health switch
    {
        ThingAreas.Critical => 0,
        ThingAreas.Warning => 1,
        _ => 2,
    };

    // One block of the incident with its alerts.
    private sealed record Block(AlertSubject Subject, IReadOnlyList<AlertState> Alerts)
    {
        public IReadOnlyList<AlertState> Open { get; } = [.. Alerts.Where(alert => alert.ResolvedAt is null)];

        public DateTimeOffset OpenedAt => Alerts.Min(alert => alert.OpenedAt);

        public AlertSeverity Worst => Alerts.Max(alert => alert.Severity);

        public string Health => ThingAreas.HealthOfThing(Open.Select(alert => alert.Severity));

        // The worst open alert and of those the first; once all resolved, the worst of them.
        public AlertState Leading => (Open.Count > 0 ? Open : Alerts)
            .OrderByDescending(alert => alert.Severity)
            .ThenBy(alert => alert.OpenedAt)
            .First();
    }
}
