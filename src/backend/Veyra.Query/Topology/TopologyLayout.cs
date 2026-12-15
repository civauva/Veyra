using System.Globalization;
using Veyra.Core.Alerts;
using Veyra.Core.Metrics;
using Veyra.Core.Topology;
using Veyra.Core.Uptime;
using Veyra.Query.Topology.Catalog;

namespace Veyra.Query.Topology;

/// <summary>
/// Builds the map of a window from the counted calls, the blocks the metrics know, and the open alerts (VEY-125,
/// ADR 0043): nodes in three columns, edges with their rates and health, hosts as frames, and a block's blast radius.
/// Pure logic, tested without a database.
/// </summary>
internal static class TopologyLayout
{
    /// <summary>The share of failed calls from which an edge is degraded.</summary>
    public const double Degraded = 0.01;

    /// <summary>The share of failed calls from which an edge is failing.</summary>
    public const double Failing = 0.05;

    /// <summary>How many hops a focus follows each way.</summary>
    public const int Hops = 2;

    /// <summary>Builds the map.</summary>
    /// <param name="calls">The calls of the window, added up per caller and target.</param>
    /// <param name="blocks">The blocks the metrics know, with their hosts.</param>
    /// <param name="alerts">The open alerts.</param>
    /// <param name="from">The start of the window.</param>
    /// <param name="to">The end of the window.</param>
    /// <param name="focus">A node to focus on, or <see langword="null"/> for the whole map.</param>
    /// <param name="catalog">What people set by hand: systems, blocks' settings, and declared dependencies.</param>
    /// <param name="reads">Which agent reads which database server.</param>
    /// <param name="mayEdit">Whether the person asking may change the dependency map's settings.</param>
    /// <param name="sees">
    /// Whether the person sees a block, by its ID (ADR 0047); <see langword="null"/> for every one. A block they do not
    /// see is left out with its edges, and an agent shows only beside a database server they see.
    /// </param>
    /// <param name="checks">
    /// The uptime checks (ADR 0049); those shown on the map become blocks of the data column, coloured by their state.
    /// </param>
    /// <param name="path">
    /// A node whose path to answer (ADR 0052): the shortest chain of dependencies from an entry block to it, then on
    /// along its failing dependencies; <see langword="null"/> for none.
    /// </param>
    /// <param name="simple">
    /// Whether the map is for the Simple view (ADR 0052): without agents, declared blocks and dependencies, the Hidden
    /// tray, or editing.
    /// </param>
    /// <param name="hosts">
    /// The hosts each service's spans named (ADR 0068); a service runs on the one its spans named last, before its
    /// metrics' host.
    /// </param>
    /// <param name="flows">
    /// Filled, when given, with the counted calls each line of the map stands for, by its ID (ADR 0069).
    /// </param>
    /// <returns>The map.</returns>
    public static TopologyResponse Build(
        IReadOnlyList<CallCount> calls,
        IReadOnlyList<MetricBlockSeen> blocks,
        IReadOnlyList<AlertState> alerts,
        DateTimeOffset from,
        DateTimeOffset to,
        string? focus,
        TopologyCatalog? catalog = null,
        IReadOnlyList<AgentRead>? reads = null,
        bool mayEdit = false,
        Func<string, bool>? sees = null,
        IReadOnlyList<CheckHealth>? checks = null,
        string? path = null,
        bool simple = false,
        IReadOnlyList<ServiceHost>? hosts = null,
        IDictionary<string, IReadOnlyList<CallKey>>? flows = null)
    {
        catalog ??= TopologyCatalog.Empty;
        reads ??= [];
        checks ??= [];
        hosts ??= [];

        ArgumentNullException.ThrowIfNull(calls);
        ArgumentNullException.ThrowIfNull(blocks);
        ArgumentNullException.ThrowIfNull(alerts);

        var seconds = Math.Max(1, (to - from).TotalSeconds);
        var nodes = new Dictionary<string, Draft>(StringComparer.Ordinal);
        var services = calls
            .Select(call => call.Service)
            .Concat(blocks.Where(seen => seen.Block.Kind == AlertBlockKind.Service).Select(seen => seen.Block.Name))
            .ToHashSet(StringComparer.OrdinalIgnoreCase);
        var known = KnownServer.From(blocks, reads);

        Draft Service(string name, string? environment)
        {
            var id = $"service:{environment}:{name}";

            if (!nodes.TryGetValue(id, out var node))
            {
                var seen = blocks.FirstOrDefault(block =>
                    block.Block.Kind == AlertBlockKind.Service
                    && block.Block.Name.Equals(name, StringComparison.OrdinalIgnoreCase)
                    && (block.Environment is null || block.Environment == environment));
                node = new Draft(id, "service", name, environment, "Service")
                {
                    Host = SpanHost(hosts, name, environment)
                        ?? (seen is { Hosts.Count: > 0 } ? seen.Hosts[0] : seen?.Host),
                    Href = $"/metrics/services/{Uri.EscapeDataString(name)}"
                        + (environment is null ? "" : $"?environment={Uri.EscapeDataString(environment)}"),
                };
                nodes[id] = node;
            }

            return node;
        }

        Draft Target(CallCount call)
        {
            switch (call.Kind)
            {
                case CallTargetKind.Service:
                    return Service(call.Target, call.Environment);
                case CallTargetKind.Http when ServiceNamed(call.Target) is { } service:
                    return Service(service, call.Environment);
                case CallTargetKind.Database:
                    return Database(call);
                case CallTargetKind.Messaging:
                    return Outside(call.Target, "Queue");
                default:
                    return Outside(call.Target, "HTTP host");
            }
        }

        string? ServiceNamed(string host) =>
            services.FirstOrDefault(service => HostNames.NamesService(host, service));

        Draft KnownDatabase(KnownServer server)
        {
            if (!nodes.TryGetValue(server.Id, out var node))
            {
                node = new Draft(server.Id, "database", server.Name, server.Environment, Engine(server.Engine))
                {
                    Host = server.Machine,
                    Href = $"/metrics/databases/{Uri.EscapeDataString(server.Engine)}/"
                        + Uri.EscapeDataString(server.Server),
                };
                nodes[server.Id] = node;
            }

            return node;
        }

        // A call reaches a server Veyra knows when the engine is one and the server's name or address names the
        // machine and instance the call went to (ADR 0068); the local machine is the caller's.
        Draft Database(CallCount call)
        {
            var parts = call.Target.Split(' ', 2);
            var system = parts[0];
            var server = parts.ElementAtOrDefault(1) ?? "";
            var target = HostNames.Address(server);
            var callerHost = Service(call.Service, call.Environment).Host;
            var machine = target.IsLocal ? callerHost : target.Machine;

            if (server.Length > 0
                && machine is not null
                && KnownServer.Reached(known, system, machine, target.Instance, call.Environment) is { } match)
            {
                return KnownDatabase(match);
            }

            var outsideId = $"database:{call.Environment}:{call.Target}";

            if (!nodes.TryGetValue(outsideId, out var outside))
            {
                outside = new Draft(
                    outsideId,
                    "database",
                    server.Length > 0 ? server : system,
                    call.Environment,
                    Engine(system))
                {
                    Host = target.IsLocal ? callerHost : null,
                    PlaceOn = target.IsLocal || target.IsIp || server.Length == 0 ? null : target.Machine,
                };
                nodes[outsideId] = outside;
            }

            return outside;
        }

        Draft Outside(string name, string label)
        {
            var id = $"external::{name}";

            if (!nodes.TryGetValue(id, out var node))
            {
                node = new Draft(id, "external", name, null, label);
                nodes[id] = node;
            }

            return node;
        }

        // Each service's own requests give its figures.
        foreach (var inbound in calls.Where(call => call.Kind == CallTargetKind.Inbound))
        {
            var node = Service(inbound.Service, inbound.Environment);
            node.Add(inbound.Calls, inbound.Errors, inbound.P95Milliseconds);
        }

        var edges = new Dictionary<string, EdgeDraft>(StringComparer.Ordinal);

        foreach (var call in calls.Where(call => call.Kind != CallTargetKind.Inbound))
        {
            var source = Service(call.Service, call.Environment);
            var target = Target(call);

            if (source.Id == target.Id)
            {
                continue;
            }

            var id = $"{source.Id}->{target.Id}";

            if (!edges.TryGetValue(id, out var edge))
            {
                edge = new EdgeDraft(id, source.Id, target.Id);
                edges[id] = edge;
            }

            edge.Add(call.Calls, call.Errors, call.P95Milliseconds);
            edge.Keys.Add(new CallKey(call.Environment, call.Service, call.Kind, call.Target));

            // A database or outside block has no requests of its own: its figures are what it was called with.
            if (target.Kind != "service")
            {
                target.Add(call.Calls, call.Errors, call.P95Milliseconds);
            }
        }

        // Databases the metrics know show even when no trace names them.
        foreach (var server in known.Where(server => server.FromMetrics))
        {
            KnownDatabase(server);
        }

        // Each agent that reads a database server sits beside it, reading it (dashed on the map).
        foreach (var read in reads.Where(_ => !simple))
        {
            var agentId = $"agent::{read.Agent}";

            if (!nodes.ContainsKey(agentId))
            {
                nodes[agentId] = new Draft(agentId, "agent", read.Agent, null, "Veyra agent") { Host = read.Host };
            }

            var blockName = $"{read.Engine} {read.Server}";
            var database = nodes.Values.FirstOrDefault(node =>
                node.Kind == "database" && node.Name.Equals(blockName, StringComparison.OrdinalIgnoreCase));

            if (database is null)
            {
                database = KnownDatabase(KnownServer.Of(known, read));
            }

            var readId = $"{agentId}->{database.Id}#reads";
            edges.TryAdd(readId, new EdgeDraft(readId, agentId, database.Id, "reads", "agents"));
        }

        // The uptime checks their owners put on the map, before the dependencies drawn by hand that connect them.
        foreach (var check in checks.Where(check => check.OnMap))
        {
            var id = $"check:{check.Environment}:{check.Name}";

            nodes[id] = new Draft(id, "check", check.Name, check.Environment, CheckLabel(check.Kind))
            {
                Host = CheckHost(check),
                Href = $"/uptime/{check.Id}",
                Check = check.State,
            };

            // A line to the service it watches, when that service is on the map (VEY-150).
            if (check.Watches is { Kind: CheckWatches.Service } watches
                && nodes.Values.FirstOrDefault(node =>
                    node.Kind == "service"
                    && node.Environment == check.Environment
                    && node.Name.Equals(watches.Name, StringComparison.OrdinalIgnoreCase)) is { } watched)
            {
                var edgeId = $"{id}->{watched.Id}#watches";
                edges[edgeId] = new EdgeDraft(edgeId, id, watched.Id, "watches", "uptime");
            }
        }

        // Dependencies drawn by hand, and the blocks only they name.
        foreach (var declared in catalog.Edges.Where(_ => !simple))
        {
            Declared(declared.From);
            Declared(declared.To);
            var id = $"{declared.From}->{declared.To}#{declared.Kind}";
            edges[id] = new EdgeDraft(id, declared.From, declared.To, declared.Kind, "declared")
            {
                Criticality = declared.Criticality,
                Note = declared.Note,
            };
        }

        void Declared(string id)
        {
            if (nodes.ContainsKey(id))
            {
                return;
            }

            var parts = id.Split(':', 3);
            nodes[id] = new Draft(id, parts[0], parts[2], parts[1].Length == 0 ? null : parts[1], "Declared")
            {
                IsDeclared = true,
            };
        }

        // Blocks someone said are the same as another (ADR 0055): their calls and lines join that block.
        JoinSameBlocks(nodes, edges, catalog, sees, Declared);

        // Where each block runs, under one name per machine (ADR 0068).
        var machines = PlaceOnHosts(nodes, edges, blocks, alerts);

        // Advice never counts against health (ADR 0061), so it neither colours a node nor counts on it.
        foreach (var alert in alerts.Where(alert =>
            alert.ResolvedAt is null && alert.Severity >= AlertSeverity.Warning))
        {
            var match = nodes.Values.FirstOrDefault(node =>
                node.Kind == KindOf(alert.Subject.Kind)
                && node.Name.Equals(alert.Subject.Name, StringComparison.OrdinalIgnoreCase)
                && (alert.Environment is null || node.Environment is null || node.Environment == alert.Environment));
            match?.Alert(alert.Severity);

            // A block that stopped reporting is drawn silent since its last figures (VEY-249): the alert measures the
            // minutes it has been silent as of its last evaluation. The rule's name is Alerting's not-reporting.
            if (match is not null && alert.Rule == "not-reporting")
            {
                match.SilentSince = alert.UpdatedAt.AddMinutes(-alert.Value);
            }
        }

        // An agent reading a database neither breaks when it fails nor may be its cause.
        var dependencies = edges.Values.Where(edge => edge.Source != "agents").ToList();
        var callers = dependencies.ToLookup(edge => edge.To, edge => edge.From);
        var callees = dependencies.ToLookup(edge => edge.From, edge => edge.To);
        var settings = catalog.Nodes.ToDictionary(node => node.Id, StringComparer.Ordinal);
        var hidden = settings.Values
            .Where(node => node.Hidden)
            .Select(node => node.Id)
            .ToHashSet(StringComparer.Ordinal);
        // A check watching a service does not call it, so it leaves the service where its callers put it.
        var callersByTraffic = dependencies
            .Where(edge => edge.Source != "uptime")
            .ToLookup(edge => edge.To, edge => edge.From);
        var columns = nodes.Values.ToDictionary(
            node => node.Id,
            node => node.Kind != "service" ? "data" : callersByTraffic[node.Id].Any() ? "services" : "entry",
            StringComparer.Ordinal);

        // The blocks the person sees; an agent beside a database server they see (ADR 0047).
        var visible = Seen(nodes, edges, sees);

        foreach (var id in hidden.Where(id => !visible.Contains(id)).ToList())
        {
            hidden.Remove(id);
        }

        TopologyFocusResponse? focused = null;
        var shown = nodes.Keys
            .Where(id => !hidden.Contains(id) && visible.Contains(id))
            .ToHashSet(StringComparer.Ordinal);

        focus = focus is null ? null : Resolve(focus, nodes);
        var members = focus is null ? [] : Members(focus, nodes, edges, visible, catalog);

        if (focus is not null && members.Count > 0)
        {
            var blast = members
                .SelectMany(member => Reach(member, callers))
                .Where(id => visible.Contains(id) && !members.Contains(id))
                .ToHashSet(StringComparer.Ordinal);
            var suspects = members
                .SelectMany(member => Reach(member, callees))
                .Where(id => visible.Contains(id) && !members.Contains(id))
                .ToHashSet(StringComparer.Ordinal);
            focused = new TopologyFocusResponse(
                focus,
                [.. members.Order(StringComparer.Ordinal)],
                [.. blast.Order(StringComparer.Ordinal)],
                [.. suspects.Order(StringComparer.Ordinal)]);
            // The agents reading it show beside it, though they neither break nor cause.
            var readers = edges.Values
                .Where(edge => edge.Source == "agents" && (members.Contains(edge.To) || members.Contains(edge.From)))
                .Select(edge => members.Contains(edge.To) ? edge.From : edge.To);
            shown =
            [
                .. members.Concat(blast).Concat(suspects).Concat(readers)
                    .Where(id => !hidden.Contains(id) && visible.Contains(id)),
            ];
        }

        var reachable = visible.Where(id => !hidden.Contains(id)).ToHashSet(StringComparer.Ordinal);
        var chain = path is not null && reachable.Contains(path)
            ? PathTo(path, dependencies, columns, reachable)
            : null;

        var ordered = nodes.Values
            .Where(node => shown.Contains(node.Id))
            .OrderBy(node => Array.IndexOf(_columns, columns[node.Id]))
            .ThenBy(node => node.Kind == "database" ? 0 : 1)
            .ThenBy(node => node.Host ?? "￿", StringComparer.Ordinal)
            .ThenBy(node => node.Name, StringComparer.OrdinalIgnoreCase)
            .ToList();
        var rows = new Dictionary<string, int>(StringComparer.Ordinal);
        var nodeResponses = ordered
            .Select(node =>
            {
                var column = columns[node.Id];
                var row = rows.GetValueOrDefault(column);
                rows[column] = row + 1;

                return node.Response(column, row, seconds, settings.GetValueOrDefault(node.Id));
            })
            .ToList();
        var edgeResponses = edges.Values
            .Where(edge => shown.Contains(edge.From) && shown.Contains(edge.To))
            .OrderBy(edge => edge.Id, StringComparer.Ordinal)
            .Select(edge => edge.Response(seconds))
            .ToList();

        foreach (var edge in edges.Values.Where(edge => flows is not null && edge.Keys.Count > 0))
        {
            flows![edge.Id] = edge.Keys;
        }
        var groups = Groups(nodeResponses, catalog, HostAlerts(alerts, machines), sees is null);
        var worst = edgeResponses
            .Where(edge => edge.Health != "ok")
            .OrderByDescending(edge => edge.ErrorRatio)
            .FirstOrDefault();

        return new TopologyResponse(
            from,
            to,
            nodeResponses,
            edgeResponses,
            groups,
            focused,
            new TopologySummaryResponse(
                nodeResponses.Count,
                nodeResponses.Count(node => node.State == "ok"),
                edgeResponses.Count(edge => edge.Health != "ok"),
                worst is null
                    ? null
                    : string.Create(
                        CultureInfo.InvariantCulture,
                        $"{NameOf(nodes, worst.From)} → {NameOf(nodes, worst.To)} · {worst.ErrorRatio:P1} errors")
                        .Replace(" %", "%", StringComparison.Ordinal)),
            [
                .. nodes.Values
                    .Where(node => !simple && hidden.Contains(node.Id))
                    .OrderBy(node => node.Name, StringComparer.OrdinalIgnoreCase)
                    .Select(node => new TopologyHiddenResponse(node.Id, node.Name, node.Label)),
            ],
            mayEdit && !simple,
            chain,
            [
                .. (catalog.GroupPlaces ?? []).Where(place =>
                    place.Id is "none" or "outside" || groups.Any(group => group.Id == place.Id)),
            ],
            [.. (catalog.BlockPlaces ?? []).Where(place => shown.Contains(place.Id))],
            catalog.Layout);
    }

    private static readonly string[] _columns = ["entry", "services", "data"];

    // Where each block runs (ADR 0068): one declared to run on a host, with no host of its own, runs there; a database
    // known only from calls runs on a known host its address names; and every name of one machine becomes its one
    // name: that of a host sending metrics, else the shortest, then the first in order. Answers a name's machine.
    private static Func<string, string> PlaceOnHosts(
        Dictionary<string, Draft> nodes,
        Dictionary<string, EdgeDraft> edges,
        IReadOnlyList<MetricBlockSeen> blocks,
        IReadOnlyList<AlertState> alerts)
    {
        foreach (var edge in edges.Values.Where(edge => edge.Kind == "runs-on"))
        {
            if (nodes.TryGetValue(edge.From, out var block)
                && block.Host is null
                && nodes.TryGetValue(edge.To, out var host)
                && host.Kind == "host")
            {
                block.Host = host.Name;
            }
        }

        var reporting = blocks
            .Where(seen => seen.Block.Kind == AlertBlockKind.Host)
            .Select(seen => seen.Block.Name)
            .ToHashSet(StringComparer.OrdinalIgnoreCase);
        var hosts = nodes.Values
            .Where(node => node.Host is not null)
            .Select(node => node.Host!)
            .Concat(reporting)
            .Distinct(StringComparer.Ordinal)
            .Order(StringComparer.Ordinal)
            .ToList();

        foreach (var database in nodes.Values.Where(node => node.Host is null && node.PlaceOn is not null))
        {
            database.Host = hosts.FirstOrDefault(host => HostNames.SameMachine(host, database.PlaceOn!));
        }

        var names = nodes.Values
            .Where(node => node.Host is not null)
            .Select(node => node.Host!)
            .Concat(reporting)
            .Concat(alerts
                .Where(alert => alert.Subject.Kind == AlertBlockKind.Host)
                .Select(alert => alert.Subject.Name))
            .Distinct(StringComparer.Ordinal)
            .OrderBy(name => reporting.Contains(name) ? 0 : 1)
            .ThenBy(name => name.Length)
            .ThenBy(name => name, StringComparer.Ordinal);
        var machines = new List<string>();
        var machineOf = new Dictionary<string, string>(StringComparer.Ordinal);

        // The names come best first, so the first name of each machine is its one name.
        foreach (var name in names)
        {
            var machine = machines.FirstOrDefault(known => HostNames.SameMachine(known, name));

            if (machine is null)
            {
                machine = name;
                machines.Add(name);
            }

            machineOf[name] = machine;
        }

        foreach (var node in nodes.Values.Where(node => node.Host is not null))
        {
            node.Host = machineOf[node.Host!];
        }

        return name => machineOf.TryGetValue(name, out var machine) ? machine : name;
    }

    // The host a service's spans named last (ADR 0068), or null when they named none.
    private static string? SpanHost(IReadOnlyList<ServiceHost> hosts, string service, string? environment) =>
        hosts
            .Where(seen => seen.Environment == environment
                && seen.Service.Equals(service, StringComparison.OrdinalIgnoreCase))
            .OrderByDescending(seen => seen.LastSeen)
            .ThenBy(seen => seen.Host, StringComparer.Ordinal)
            .Select(seen => seen.Host)
            .FirstOrDefault();

    // The frames of the map and the districts of the city (ADR 0052): hosts, systems, and environments, each with the
    // health of its blocks. A host also carries its own worst alert. One with an alert but no block still has a group,
    // when the person sees every block, so its alert has a place.
    private static List<TopologyGroupResponse> Groups(
        List<TopologyNodeResponse> nodes,
        TopologyCatalog catalog,
        Dictionary<string, (bool Critical, int Count)> hostAlerts,
        bool everyBlock)
    {
        static TopologyGroupResponse Group(
            string id,
            string kind,
            string name,
            List<TopologyNodeResponse> members,
            string? criticality = null,
            (bool Critical, int Count)? own = null) => new(
            id,
            kind,
            name,
            [.. members.Select(node => node.Id)],
            criticality,
            members.Count(node => node.State == "critical"),
            members.Count(node => node.State == "warning"),
            members.Count(node => node.State == "ok"),
            own is { } alerts ? (alerts.Critical ? "critical" : "warning") : kind == "host" ? "ok" : null,
            own?.Count ?? 0);

        var hosts = nodes
            .Where(node => node.Host is not null)
            .Select(node => node.Host!)
            .Concat(everyBlock ? hostAlerts.Keys : [])
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Order(StringComparer.Ordinal);
        var environments = nodes
            .Where(node => node.Environment is not null)
            .Select(node => node.Environment!)
            .Distinct(StringComparer.Ordinal)
            .Order(StringComparer.Ordinal);

        return
        [
            .. hosts.Select(host => Group(
                $"host:{host}",
                "host",
                host,
                [.. nodes.Where(node => host.Equals(node.Host, StringComparison.OrdinalIgnoreCase))],
                HostCriticality(catalog, host),
                hostAlerts.TryGetValue(host, out var own) ? own : null)),
            .. catalog.Systems.Select(system => Group(
                system.Id,
                "system",
                system.Name,
                [.. nodes.Where(node => node.System == system.Id)],
                system.Criticality)),
            .. environments.Select(environment => Group(
                $"environment:{environment}",
                "environment",
                environment,
                [.. nodes.Where(node => node.Environment == environment)])),
        ];
    }

    // How much a host matters, as set on its block (host::name) (VEY-211); null on the observed map (ADR 0079).
    private static string? HostCriticality(TopologyCatalog catalog, string host) =>
        catalog.Nodes
            .Where(node => node.Criticality is not null
                && node.Id.StartsWith("host::", StringComparison.Ordinal)
                && HostNames.SameMachine(node.Id["host::".Length..], host))
            .Select(node => node.Criticality)
            .FirstOrDefault();

    // Each host's own open alerts (ADR 0012), by name: whether one is critical, and how many.
    // A host named another way is counted under its machine's one name (ADR 0068).
    private static Dictionary<string, (bool Critical, int Count)> HostAlerts(
        IReadOnlyList<AlertState> alerts,
        Func<string, string> machine) =>
        alerts
            .Where(alert => alert.ResolvedAt is null
                && alert.Severity >= AlertSeverity.Warning
                && alert.Subject.Kind == AlertBlockKind.Host)
            .GroupBy(alert => machine(alert.Subject.Name), StringComparer.OrdinalIgnoreCase)
            .ToDictionary(
                group => group.Key,
                group => (group.Any(alert => alert.Severity == AlertSeverity.Critical), group.Count()),
                StringComparer.OrdinalIgnoreCase);

    // The path of an alert on a node (ADR 0052): the shortest chain from an entry block to it, against the direction of
    // the dependencies, then on from it along the worst failing dependency while there is one.
    private static List<string> PathTo(
        string target,
        List<EdgeDraft> dependencies,
        Dictionary<string, string> columns,
        HashSet<string> visible)
    {
        var callers = dependencies
            .Where(edge => visible.Contains(edge.From) && visible.Contains(edge.To))
            .ToLookup(edge => edge.To, edge => edge.From);
        var reachedFrom = new Dictionary<string, string>(StringComparer.Ordinal) { [target] = target };
        var queue = new Queue<string>([target]);
        var start = target;

        while (queue.Count > 0)
        {
            var node = queue.Dequeue();

            if (columns[node] == "entry" || !callers[node].Any())
            {
                start = node;
                break;
            }

            foreach (var caller in callers[node].Order(StringComparer.Ordinal))
            {
                if (reachedFrom.TryAdd(caller, node))
                {
                    queue.Enqueue(caller);
                }
            }
        }

        var chain = new List<string> { start };

        while (chain[^1] != target)
        {
            chain.Add(reachedFrom[chain[^1]]);
        }

        var onward = chain.ToHashSet(StringComparer.Ordinal);

        while (dependencies
            .Where(edge => edge.From == chain[^1] && visible.Contains(edge.To) && !onward.Contains(edge.To))
            .Where(edge => edge.ErrorRatio >= Failing)
            .OrderByDescending(edge => edge.ErrorRatio)
            .ThenBy(edge => edge.To, StringComparer.Ordinal)
            .FirstOrDefault() is { } failing)
        {
            chain.Add(failing.To);
            onward.Add(failing.To);
        }

        return chain;
    }

    // The blocks a focus stands for (VEY-125): a block the person sees alone, or for a host, the blocks they see that
    // run on it, by their own host or a declared "runs on" to a host of that name. The host's own declared block is not
    // one. A system stands for the blocks put in it, an environment for its blocks (VEY-211).
    private static HashSet<string> Members(
        string focus,
        Dictionary<string, Draft> nodes,
        Dictionary<string, EdgeDraft> edges,
        HashSet<string> visible,
        TopologyCatalog catalog)
    {
        if (nodes.ContainsKey(focus))
        {
            return visible.Contains(focus) ? [focus] : [];
        }

        if (catalog.Systems.Any(system => system.Id == focus))
        {
            return catalog.Nodes
                .Where(node => node.System == focus && nodes.ContainsKey(node.Id) && visible.Contains(node.Id))
                .Select(node => node.Id)
                .ToHashSet(StringComparer.Ordinal);
        }

        if (focus.StartsWith("environment:", StringComparison.Ordinal))
        {
            var environment = focus["environment:".Length..];

            return nodes.Values
                .Where(node => node.Environment == environment && visible.Contains(node.Id))
                .Select(node => node.Id)
                .ToHashSet(StringComparer.Ordinal);
        }

        if (!focus.StartsWith("host:", StringComparison.Ordinal))
        {
            return [];
        }

        var host = focus["host:".Length..];
        var declared = edges.Values
            .Where(edge => edge.Kind == "runs-on"
                && nodes.TryGetValue(edge.To, out var target)
                && target.Kind == "host"
                && HostNames.SameMachine(target.Name, host))
            .Select(edge => edge.From);

        return nodes.Values
            .Where(node => node.Kind != "host" && node.Host is not null && HostNames.SameMachine(node.Host, host))
            .Select(node => node.Id)
            .Concat(declared)
            .Where(visible.Contains)
            .ToHashSet(StringComparer.Ordinal);
    }

    // A focus as the map knows it (VEY-125). A block asked for without its environment (kind::name), as a screen that
    // does not know it asks, is the block of that kind and name when only one environment has it; otherwise, as asked.
    private static string Resolve(string focus, Dictionary<string, Draft> nodes)
    {
        var parts = focus.Split(':', 3);

        if (nodes.ContainsKey(focus) || parts.Length < 3 || parts[1].Length > 0 || parts[0] is "external" or "host")
        {
            return focus;
        }

        var found = nodes.Values
            .Where(node => node.Id.Equals(
                $"{parts[0]}:{node.Environment}:{parts[2]}",
                StringComparison.OrdinalIgnoreCase))
            .Select(node => node.Id)
            .Take(2)
            .ToList();

        return found.Count == 1 ? found[0] : focus;
    }

    // The nodes within two hops along one direction of the edges.
    private static HashSet<string> Reach(string start, ILookup<string, string> next)
    {
        var reached = new HashSet<string>(StringComparer.Ordinal);
        var frontier = new List<string> { start };

        for (var hop = 0; hop < Hops; hop++)
        {
            frontier = [.. frontier.SelectMany(node => next[node]).Where(node => node != start && reached.Add(node))];
        }

        return reached;
    }

    // The blocks the person sees, and each agent that reads a database server they see: its reads follow the server.
    private static HashSet<string> Seen(
        Dictionary<string, Draft> nodes,
        Dictionary<string, EdgeDraft> edges,
        Func<string, bool>? sees)
    {
        if (sees is null)
        {
            return [.. nodes.Keys];
        }

        var seen = nodes.Keys.Where(sees).ToHashSet(StringComparer.Ordinal);
        seen.UnionWith(edges.Values
            .Where(edge => edge.Source == "agents" && seen.Contains(edge.To))
            .Select(edge => edge.From));

        return seen;
    }

    private static string NameOf(Dictionary<string, Draft> nodes, string id) =>
        nodes.TryGetValue(id, out var node) ? node.Name : id;

    private static string KindOf(AlertBlockKind kind) => kind switch
    {
        AlertBlockKind.Service => "service",
        AlertBlockKind.Database => "database",
        AlertBlockKind.Check => "check",
        _ => "other",
    };

    private static string CheckLabel(string kind) => kind switch
    {
        "tcp" => "TCP check",
        "dns" => "DNS check",
        "ping" => "Ping check",
        "windows-service" => "Windows service check",
        _ => "HTTP(S) check",
    };

    // A check that watches a host sits in its frame; a Windows service always watches the host it runs on, which its
    // target names after the service: "Spooler on win-01".
    private static string? CheckHost(CheckHealth check)
    {
        if (check.Watches is { Kind: CheckWatches.Host } watches)
        {
            return watches.Name;
        }

        var on = check.Target.LastIndexOf(" on ", StringComparison.Ordinal);

        return check.Kind == "windows-service" && on >= 0 ? check.Target[(on + 4)..] : null;
    }

    private static string Engine(string system) => system.ToLowerInvariant() switch
    {
        "microsoft.sql_server" or "mssql" or "sqlserver" => "SQL Server",
        "postgresql" or "postgres" => "PostgreSQL",
        "mysql" => "MySQL",
        "mariadb" => "MariaDB",
        "redis" => "Redis",
        "mongodb" => "MongoDB",
        "oracle" => "Oracle",
        "sqlite" => "SQLite",
        _ => system,
    };

    private static string Health(double? errors) =>
        errors >= Failing ? "failing" : errors >= Degraded ? "degraded" : "ok";

    // Joins each block someone said is the same as another into it (ADR 0055): its figures, its lines, and its name. A
    // block whose target the person does not see stays as it is (ADR 0047). A target not drawn yet is drawn, as a
    // declared block is, so the line has somewhere to go.
    private static void JoinSameBlocks(
        Dictionary<string, Draft> nodes,
        Dictionary<string, EdgeDraft> edges,
        TopologyCatalog catalog,
        Func<string, bool>? sees,
        Action<string> declare)
    {
        foreach (var setting in catalog.Nodes.Where(node => node.SameAs is { Length: > 0 }))
        {
            var target = setting.SameAs!;

            if (target == setting.Id
                || !nodes.TryGetValue(setting.Id, out var joined)
                || (sees is not null && !sees(target)))
            {
                continue;
            }

            declare(target);
            var into = nodes[target];
            into.Absorb(joined);
            nodes.Remove(setting.Id);

            foreach (var edge in edges.Values.Where(edge => edge.From == setting.Id || edge.To == setting.Id).ToList())
            {
                edges.Remove(edge.Id);
                var from = edge.From == setting.Id ? target : edge.From;
                var to = edge.To == setting.Id ? target : edge.To;

                if (from == to)
                {
                    continue;
                }

                var id = edge.Id.Replace(edge.From + "->" + edge.To, from + "->" + to, StringComparison.Ordinal);

                if (edges.TryGetValue(id, out var existing))
                {
                    existing.Absorb(edge);
                }
                else
                {
                    edges[id] = edge.MovedTo(id, from, to);
                }
            }
        }
    }

    // A database server Veyra knows (ADR 0068): from its metrics, from Settings through the agent that reads it, or
    // both, with the address and instance Settings gave it.
    private sealed record KnownServer(
        string Id,
        string Name,
        string Engine,
        string Server,
        string? Environment,
        bool FromMetrics,
        string? MetricsHost,
        string? Address = null,
        string? Instance = null,
        string? AgentHost = null)
    {
        // The machine it runs on: its metrics' host, else the one its address names, and the agent's when that is
        // the local machine. An IP address names none.
        public string? Machine => MetricsHost ?? (Address is null ? null : HostNames.Address(Address) switch
        {
            { IsLocal: true } => AgentHost,
            { IsIp: false } named => named.Machine.Split('.')[0],
            _ => null,
        });

        public static List<KnownServer> From(IReadOnlyList<MetricBlockSeen> blocks, IReadOnlyList<AgentRead> reads)
        {
            var known = blocks
                .Where(seen => seen.Block.Kind == AlertBlockKind.Database)
                .Select(seen => new KnownServer(
                    $"database:{seen.Environment}:{seen.Block.Name}",
                    seen.Block.Name,
                    seen.Block.Name.Split(' ', 2)[0],
                    seen.Block.Server ?? "",
                    seen.Environment,
                    FromMetrics: true,
                    seen.Hosts.Count > 0 ? seen.Hosts[0] : seen.Host))
                .ToList();

            foreach (var read in reads)
            {
                var name = $"{read.Engine} {read.Server}";
                var index = known.FindIndex(server => server.Name.Equals(name, StringComparison.OrdinalIgnoreCase));

                if (index >= 0)
                {
                    known[index] = known[index] with
                    {
                        Address = read.Address,
                        Instance = read.Instance,
                        AgentHost = read.Host,
                    };
                }
                else
                {
                    known.Add(new KnownServer(
                        $"database:{read.Environment}:{name}",
                        name,
                        read.Engine,
                        read.Server,
                        read.Environment,
                        FromMetrics: false,
                        MetricsHost: null,
                        read.Address,
                        read.Instance,
                        read.Host));
                }
            }

            return known;
        }

        public static KnownServer Of(List<KnownServer> known, AgentRead read) =>
            known.First(server =>
                server.Name.Equals($"{read.Engine} {read.Server}", StringComparison.OrdinalIgnoreCase));

        // The server a call reached: of one engine, its name naming the machine and instance before its address, then
        // the one of the call's environment, then the first by name.
        public static KnownServer? Reached(
            List<KnownServer> known,
            string system,
            string machine,
            string? instance,
            string? environment) =>
            known
                .Where(server => TopologyLayout.Engine(server.Engine)
                    .Equals(TopologyLayout.Engine(system), StringComparison.OrdinalIgnoreCase))
                .Select(server => (Server: server, Rank: server.Rank(machine, instance)))
                .Where(pair => pair.Rank >= 0)
                .OrderBy(pair => pair.Rank)
                .ThenBy(pair => pair.Server.Environment == environment ? 0 : 1)
                .ThenBy(pair => pair.Server.Name, StringComparer.Ordinal)
                .Select(pair => pair.Server)
                .FirstOrDefault();

        private static bool Names(
            string address,
            string? localHost,
            string? knownInstance,
            string machine,
            string? instance)
        {
            var parsed = HostNames.Address(address);
            var named = parsed.IsLocal ? localHost : parsed.Machine;
            var its = knownInstance ?? parsed.Instance;

            return named is not null
                && HostNames.SameMachine(named, machine)
                && (its is null || instance is null || its.Equals(instance, StringComparison.OrdinalIgnoreCase));
        }

        private int Rank(string machine, string? instance) =>
            Names(Server, MetricsHost ?? AgentHost, null, machine, instance) ? 0
            : Address is not null && Names(Address, AgentHost, Instance, machine, instance) ? 1
            : -1;
    }

    // A node as it is gathered: its calls, errors, slowest p95, and worst alert.
    private sealed class Draft(string id, string kind, string name, string? environment, string label)
    {
        private readonly List<string> _standsFor = [];

        private long _calls;
        private long _errors;
        private double? _p95;
        private int _alerts;
        private bool _critical;

        public string Id { get; } = id;

        public string Kind { get; } = kind;

        public string Name { get; } = name;

        public string? Environment { get; } = environment;

        public string? Host { get; set; }

        // The machine a database known only from calls names (ADR 0068), placed on a known host of that name.
        public string? PlaceOn { get; init; }

        public string? Href { get; init; }

        public string Label { get; } = label;

        public bool IsDeclared { get; init; }

        // An uptime check's state; down shows as a critical alert even before its alert opens.
        public UptimeState? Check { get; init; }

        public void Add(long calls, long errors, double? p95)
        {
            _calls += calls;
            _errors += errors;
            _p95 = p95 is { } value ? Math.Max(_p95 ?? 0, value) : _p95;
        }

        // Takes in a block that is the same as this one (ADR 0055): its calls, and its name for the panel to say.
        public void Absorb(Draft other)
        {
            Add(other._calls, other._errors, other._p95);
            _alerts += other._alerts;
            _critical |= other._critical;
            _standsFor.Add(other.Kind == "database" ? other.Name.Split(' ', 2)[^1] : other.Name);
            _standsFor.AddRange(other._standsFor);
        }

        // Since when it has sent nothing, while its not-reporting alert is open (VEY-249).
        public DateTimeOffset? SilentSince { get; set; }

        public void Alert(AlertSeverity severity)
        {
            _alerts++;
            _critical |= severity == AlertSeverity.Critical;
        }

        public TopologyNodeResponse Response(
            string column,
            int row,
            double seconds,
            TopologyNodeSetting? setting) => new(
            Id,
            Kind,
            Name,
            Environment,
            Host,
            column,
            row,
            Label,
            Check == UptimeState.Down || _critical ? "critical" : _alerts == 0 ? "ok" : "warning",
            _alerts,
            _calls == 0 ? null : _calls / seconds,
            _calls == 0 ? null : (double)_errors / _calls,
            _p95,
            Href,
            setting?.System,
            setting?.Criticality,
            setting?.Pinned,
            IsDeclared,
            Check?.ToString().ToLowerInvariant(),
            _standsFor.Count == 0 ? null : _standsFor,
            setting?.Size,
            SilentSince: SilentSince);
    }

    // An edge as it is gathered from the calls of one caller to one target.
    private sealed class EdgeDraft(string id, string from, string to, string kind = "calls", string source = "traces")
    {
        private long _calls;
        private long _errors;
        private double? _p95;

        // The counted calls the line stands for (ADR 0069): one, or several when blocks were joined.
        public List<CallKey> Keys { get; } = [];

        public string Id { get; } = id;

        public string From { get; } = from;

        public string To { get; } = to;

        public string Source { get; } = source;

        public string Kind { get; } = kind;

        public string? Criticality { get; init; }

        public string? Note { get; init; }

        // The share of its calls that failed, or null without calls.
        public double? ErrorRatio => _calls == 0 ? null : (double)_errors / _calls;

        public void Add(long calls, long errors, double? p95)
        {
            _calls += calls;
            _errors += errors;
            _p95 = p95 is { } value ? Math.Max(_p95 ?? 0, value) : _p95;
        }

        // Takes in the calls of a line that joined this one when its block was joined into another (ADR 0055).
        public void Absorb(EdgeDraft other)
        {
            Add(other._calls, other._errors, other._p95);
            Keys.AddRange(other.Keys.Where(key => !Keys.Contains(key)));
        }

        // The same line between other blocks, with its figures and what someone set on it.
        public EdgeDraft MovedTo(string id, string from, string to)
        {
            var moved = new EdgeDraft(id, from, to, Kind, Source) { Criticality = Criticality, Note = Note };
            moved.Absorb(this);

            return moved;
        }

        public TopologyEdgeResponse Response(double seconds)
        {
            double? errors = _calls == 0 ? null : (double)_errors / _calls;

            return new TopologyEdgeResponse(
                Id,
                From,
                To,
                Kind,
                _calls == 0 ? null : _calls / seconds,
                errors,
                _p95,
                Health(errors),
                Source,
                Criticality,
                Note);
        }
    }
}
