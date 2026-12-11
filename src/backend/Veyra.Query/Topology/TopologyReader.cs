using Veyra.Core.Alerts;
using Veyra.Core.Security;
using Veyra.Core.Topology;
using Veyra.Core.Uptime;
using Veyra.Query.Incidents;
using Veyra.Query.Topology.Catalog;

namespace Veyra.Query.Topology;

/// <summary>
/// Reads the topology's one model for the map and the city alike (ADR 0052): the calls of the window, the blocks, the
/// open alerts, the catalog, the agents' reads, and the uptime checks, each kept to what the person sees (ADR 0047),
/// then built by <see cref="TopologyLayout"/>. Both endpoints go through here, so they never differ.
/// </summary>
/// <param name="calls">The calls counted per minute.</param>
/// <param name="blocks">The blocks the metrics know, with their hosts.</param>
/// <param name="alerts">The open alerts.</param>
/// <param name="catalog">What people set by hand.</param>
/// <param name="reads">Which agent reads which database server.</param>
/// <param name="access">
/// The person's access: their scope, whether they are kept to Simple, and whether they edit.
/// </param>
/// <param name="clock">The time now, for the default window.</param>
/// <param name="uptime">The uptime checks, some of which stand on the map (ADR 0049); none without the module.</param>
internal sealed class TopologyReader(
    ICallCounts calls,
    BlockRelations blocks,
    IAlertStates alerts,
    TopologyCatalogStore catalog,
    IAgentReads reads,
    ICallerAccess access,
    TimeProvider clock,
    IUptimeHealth? uptime = null)
{
    /// <summary>The window when none is given.</summary>
    public static readonly TimeSpan DefaultWindow = TimeSpan.FromHours(1);

    /// <summary>The longest window: as long as the calls are kept.</summary>
    public static readonly TimeSpan MaxWindow = TimeSpan.FromDays(7);

    /// <summary>How far back a service's spans say where it runs (ADR 0068).</summary>
    public static readonly TimeSpan HostsWindow = TimeSpan.FromDays(1);

    /// <summary>The problem a window that is not before its end, or longer than 7 days, gets.</summary>
    public const string BadWindow = "The window is from before to, at most 7 days.";

    /// <summary>
    /// Whether the read is for the Simple view: a person kept to Simple always is (ADR 0047), and anyone may ask for
    /// it.
    /// </summary>
    /// <param name="view">The view asked for: <c>simple</c>, <c>advanced</c>, or nothing for Advanced.</param>
    /// <returns><see langword="true"/> for the Simple view.</returns>
    public bool IsSimple(string? view) =>
        access.Current.SimpleOnly || string.Equals(view, "simple", StringComparison.OrdinalIgnoreCase);

    /// <summary>Reads and builds the model.</summary>
    /// <param name="from">The start of the window; an hour before its end by default.</param>
    /// <param name="to">The end of the window; now by default.</param>
    /// <param name="environment">One environment, or every one.</param>
    /// <param name="focus">A node to focus on, or <see langword="null"/>.</param>
    /// <param name="path">A node whose path to answer, or <see langword="null"/>.</param>
    /// <param name="simple">Whether it is for the Simple view.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <param name="flows">Filled, when given, with the counted calls each line stands for (ADR 0069).</param>
    /// <returns>The model, or <see langword="null"/> when the window is invalid.</returns>
    public async Task<TopologyModel?> ReadAsync(
        DateTimeOffset? from,
        DateTimeOffset? to,
        string? environment,
        string? focus,
        string? path,
        bool simple,
        CancellationToken cancellationToken,
        IDictionary<string, IReadOnlyList<CallKey>>? flows = null)
    {
        var now = clock.GetUtcNow();
        var end = to is { } asked && asked < now ? asked : now;
        var start = from ?? end - DefaultWindow;

        if (start >= end || end - start > MaxWindow)
        {
            return null;
        }

        // Only the person's environments: their calls, blocks, alerts, reads, and the hand-made parts that name them
        // (ADR 0047). A block without an environment belongs to every one, for those who see every one.
        var scope = access.Current.Scope;
        var only = string.IsNullOrWhiteSpace(environment) ? null : environment.Trim();
        var counted = await calls.ListAsync(start, end, scope.Narrow(only), cancellationToken);
        // Where each service ran in the day before the window ends (ADR 0068).
        var serviceHosts = await calls.ListHostsAsync(end - HostsWindow, scope.Narrow(only), cancellationToken);
        var known = (await blocks.ListBlocksAsync(cancellationToken))
            .Where(block => only is null || block.Environment is null || block.Environment == only)
            .Where(block => scope.Sees(block.Environment))
            .ToList();
        var open = (await alerts.ListAsync(now, cancellationToken))
            .Where(alert => alert.ResolvedAt is null
                && (only is null || alert.Environment is null || alert.Environment == only))
            .Where(alert => scope.Sees(alert.Environment))
            .ToList();
        // Observed only (ADR 0078): of the catalog, only the systems, the hidden blocks, and the same blocks.
        var settings = ObservedCatalog.Of(Visible(await catalog.GetAsync(cancellationToken), scope));
        var agentReads = (await reads.ListAsync(cancellationToken))
            .Where(read => only is null || read.Environment is null || read.Environment == only)
            .Where(read => scope.Sees(read.Environment))
            .ToList();
        var checks = uptime is null
            ? []
            : (await uptime.ListAsync(cancellationToken))
                .Where(check => check.OnMap && (only is null || check.Environment == only))
                .Where(check => scope.Sees(check.Environment))
                .ToList();

        TopologyResponse Build(string? focused) => TopologyLayout.Build(
            counted,
            known,
            open,
            start,
            end,
            string.IsNullOrWhiteSpace(focused) ? null : focused,
            settings,
            agentReads,
            access.Current.IsAdmin,
            scope.Blocks is null ? null : scope.SeesBlock,
            checks,
            string.IsNullOrWhiteSpace(path) ? null : path,
            simple,
            serviceHosts,
            flows);

        var map = Build(focus);

        // A system none of whose blocks the person sees is left out, as it is for them empty.
        if (scope.IsLimited)
        {
            map = map with
            {
                Groups = [.. map.Groups.Where(group => group.Kind != "system" || group.NodeIds.Count > 0)],
            };
        }

        return new TopologyModel(
            map,
            settings.Nodes.Where(node => node.Hidden).Select(node => node.Id).ToHashSet(StringComparer.Ordinal),
            scope,
            Build,
            settings.Nodes.Where(node => node.CityPinned).Select(node => node.Id).ToHashSet(StringComparer.Ordinal));
    }

    /// <summary>
    /// Whether the person sees a block by its ID, <c>kind:environment:name</c>: its environment, and the block itself
    /// when their teams name blocks (ADR 0047). A block without an environment is seen by those who see every one.
    /// </summary>
    /// <param name="scope">What the person sees.</param>
    /// <param name="id">The block's ID.</param>
    /// <returns><see langword="true"/> when they see it.</returns>
    public static bool Sees(ReadScope scope, string id)
    {
        ArgumentNullException.ThrowIfNull(scope);
        ArgumentNullException.ThrowIfNull(id);

        var environment = id.Split(':', 3) is [_, { Length: > 0 } named, _] ? named : null;

        return scope.Sees(environment) && (scope.Blocks is null || scope.SeesBlock(id));
    }

    /// <summary>
    /// The hand-made parts that name only blocks of the person's environments (ADR 0047). A block's ID names its
    /// environment second, <c>kind:environment:name</c>.
    /// </summary>
    /// <param name="catalog">The catalog as saved.</param>
    /// <param name="scope">What the person sees.</param>
    /// <returns>The part of it they see.</returns>
    public static TopologyCatalog Visible(TopologyCatalog catalog, ReadScope scope)
    {
        ArgumentNullException.ThrowIfNull(catalog);
        ArgumentNullException.ThrowIfNull(scope);

        if (!scope.IsLimited)
        {
            return catalog;
        }

        // Within them, only the blocks they see, and the systems that hold any of those (ADR 0047).
        bool Sees(string id) =>
            id.Split(':', 3) is [_, { Length: > 0 } named, _] && scope.Sees(named)
            && (scope.Blocks is null || scope.SeesBlock(id));

        var nodes = catalog.Nodes.Where(node => Sees(node.Id)).ToList();

        return catalog with
        {
            Systems = scope.Blocks is null
                ? catalog.Systems
                : [.. catalog.Systems.Where(system => nodes.Any(node => node.System == system.Id))],
            Nodes = nodes,
            Edges = [.. catalog.Edges.Where(edge => Sees(edge.From) && Sees(edge.To))],
        };
    }
}
