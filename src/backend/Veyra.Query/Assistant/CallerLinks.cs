using System.Globalization;
using Veyra.Core.Assistant;
using Veyra.Core.Security;
using Veyra.Core.Things;
using Veyra.Query.Things;
using Veyra.Query.Topology;

namespace Veyra.Query.Assistant;

/// <summary>
/// The things that call a thing and that it calls, from the topology's lines (ADR 0043), as Related links of the
/// Assistant (ADR 0070). Pure; tested without a database.
/// </summary>
internal static class CallerLinks
{
    /// <summary>Links to the thing's callers and callees the person may open, the busiest first.</summary>
    /// <param name="map">The topology as the person sees it.</param>
    /// <param name="thing">The thing.</param>
    /// <param name="access">The person's access: a link goes only to a kind whose area they may view.</param>
    /// <returns>The links; none when the thing is not on the map.</returns>
    public static IReadOnlyList<RelatedLink> Of(TopologyResponse map, ThingId thing, CallerAccess access)
    {
        ArgumentNullException.ThrowIfNull(map);
        ArgumentNullException.ThrowIfNull(thing);
        ArgumentNullException.ThrowIfNull(access);

        var nodes = map.Nodes.ToDictionary(node => node.Id, StringComparer.Ordinal);
        var self = map.Nodes
            .Where(node => node.Kind == thing.Kind
                && string.Equals(node.Name, thing.Name, StringComparison.Ordinal)
                && (thing.EnvironmentOrNull is null || node.Environment == thing.EnvironmentOrNull))
            .Select(node => node.Id)
            .ToHashSet(StringComparer.Ordinal);

        if (self.Count == 0)
        {
            return [];
        }

        var calls = map.Edges
            .Where(edge => self.Contains(edge.To) && !self.Contains(edge.From))
            .Select(edge => (Edge: edge, Other: edge.From, Calls: true))
            .Concat(map.Edges
                .Where(edge => self.Contains(edge.From) && !self.Contains(edge.To))
                .Select(edge => (Edge: edge, Other: edge.To, Calls: false)));

        return
        [
            .. calls
                .Where(call => nodes.ContainsKey(call.Other))
                .Select(call => (call.Edge, Node: nodes[call.Other], call.Calls))
                .Where(call => Href(call.Node) is not null && ThingAccess.Reads(access, call.Node.Kind))
                .OrderByDescending(call => call.Edge.CallsPerSecond ?? 0)
                .Select(call => new RelatedLink(
                    call.Node.Name,
                    Href(call.Node)!,
                    Why(call.Edge, call.Calls),
                    call.Edge.ErrorRatio is > 0 ? 70 : 60)),
        ];
    }

    /// <summary>The page of a block on the map, or <see langword="null"/> for one without a page of its own.</summary>
    /// <param name="node">The block.</param>
    /// <returns>The app's path.</returns>
    internal static string? Href(TopologyNodeResponse node)
    {
        ArgumentNullException.ThrowIfNull(node);

        switch (node.Kind)
        {
            case ThingKinds.Service:
                return $"/services/{Uri.EscapeDataString(node.Name)}";
            case ThingKinds.Host:
                return $"/hosts/{Uri.EscapeDataString(node.Name)}";
            case ThingKinds.Database:
                var parts = node.Name.Split(' ', 2);

                return parts.Length == 2
                    ? $"/databases/{Uri.EscapeDataString(parts[0])}/{Uri.EscapeDataString(parts[1])}"
                    : null;
            default:
                return null;
        }
    }

    // "Calls it, 12 a second, 3% failing", or "It calls this, …".
    private static string Why(TopologyEdgeResponse edge, bool calls)
    {
        var who = calls ? "Calls it" : "It calls this";
        var rate = edge.CallsPerSecond is { } perSecond
            ? perSecond >= 1
                ? $", {perSecond.ToString("0.#", CultureInfo.InvariantCulture)} a second"
                : $", {(perSecond * 60).ToString("0.#", CultureInfo.InvariantCulture)} a minute"
            : "";
        var failing = edge.ErrorRatio is > 0 and var ratio
            ? $", {(ratio * 100).ToString("0.#", CultureInfo.InvariantCulture)}% failing"
            : "";

        return who + rate + failing;
    }
}
