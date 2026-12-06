namespace Veyra.Query.Topology.Catalog;

/// <summary>
/// What a saved topology catalog must hold (VEY-125, ADR 0043). Pure logic, tested without a database.
/// </summary>
internal static class TopologyCatalogRules
{
    /// <summary>The kinds of block a map ID may name.</summary>
    public static readonly string[] Kinds = ["service", "database", "external", "host", "container", "agent", "check"];

    /// <summary>What a dependency may mean.</summary>
    public static readonly string[] EdgeKinds = ["calls", "reads", "writes", "runs-on", "feeds"];

    /// <summary>How much a block or system may matter.</summary>
    public static readonly string[] Criticalities = ["critical", "normal", "low"];

    /// <summary>The narrowest a block's card may be, its own width on the map (VEY-169).</summary>
    public const double LeastWidth = 128;

    /// <summary>The widest a block's card may be.</summary>
    public const double MostWidth = 480;

    /// <summary>The lowest a block's card may be, its own height on the map.</summary>
    public const double LeastHeight = 62;

    /// <summary>The highest a block's card may be.</summary>
    public const double MostHeight = 240;

    private const int _maxName = 100;
    private const int _maxNote = 500;
    private const int _maxSystems = 200;
    private const int _maxNodes = 2_000;
    private const int _maxEdges = 2_000;

    /// <summary>Why a catalog may not be saved, in words for the screen.</summary>
    /// <param name="catalog">The catalog.</param>
    /// <returns>The problem, or <see langword="null"/> when it may be saved.</returns>
    public static string? Problem(TopologyCatalog catalog)
    {
        ArgumentNullException.ThrowIfNull(catalog);

        if (catalog.Systems.Count > _maxSystems || catalog.Nodes.Count > _maxNodes || catalog.Edges.Count > _maxEdges)
        {
            return "The topology holds at most 200 systems, 2,000 blocks, and 2,000 dependencies.";
        }

        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var ids = new HashSet<string>(StringComparer.Ordinal);

        foreach (var system in catalog.Systems)
        {
            var name = system.Name?.Trim() ?? "";

            if (name.Length is 0 or > _maxName || string.IsNullOrWhiteSpace(system.Id) || system.Id.Length > _maxName)
            {
                return "A system needs a name of up to 100 characters.";
            }

            if (!names.Add(name) || !ids.Add(system.Id))
            {
                return $"Two systems are named {name}.";
            }

            if (!Criticality(system.Criticality))
            {
                return "Criticality is critical, normal, or low.";
            }
        }

        var nodes = new HashSet<string>(StringComparer.Ordinal);

        foreach (var node in catalog.Nodes)
        {
            if (!IsId(node.Id) || !nodes.Add(node.Id))
            {
                return $"A block is named {node.Id}; the map names blocks kind:environment:name, each once.";
            }

            if (node.System is not null && !ids.Contains(node.System))
            {
                return $"The block {node.Id} names a system that is not in the list.";
            }

            if (!Criticality(node.Criticality))
            {
                return "Criticality is critical, normal, or low.";
            }

            if (node.Pinned is { } pin && (!double.IsFinite(pin.X) || !double.IsFinite(pin.Y)))
            {
                return $"The block {node.Id} is pinned outside the map.";
            }

            if (node.Size is { } size && !(size.Width is >= LeastWidth and <= MostWidth && size.Height is >= LeastHeight and <= MostHeight))
            {
                return $"A block's card is {LeastWidth:0} to {MostWidth:0} wide and {LeastHeight:0} to {MostHeight:0} high.";
            }
        }

        // A block the same as another (ADR 0055): a fitting kind, never itself, and never a target that is itself joined.
        var joined = catalog.Nodes.Where(node => node.SameAs is not null).Select(node => node.Id).ToHashSet(StringComparer.Ordinal);

        foreach (var node in catalog.Nodes.Where(node => node.SameAs is not null))
        {
            if (!IsId(node.SameAs) || node.SameAs == node.Id)
            {
                return $"The block {node.Id} must be the same as another block, named kind:environment:name.";
            }

            if (!Fits(node.Id, node.SameAs!))
            {
                return "A database can be the same as a database, an HTTP host as a service or a host, and a service as a "
                    + "service.";
            }

            if (joined.Contains(node.SameAs!))
            {
                return $"The block {node.SameAs} is itself the same as another; choose that one.";
            }
        }

        var edges = new HashSet<(string, string, string)>();

        foreach (var edge in catalog.Edges)
        {
            if (!IsId(edge.From) || !IsId(edge.To))
            {
                return "A dependency names its blocks kind:environment:name.";
            }

            if (edge.From == edge.To)
            {
                return "A block cannot depend on itself.";
            }

            if (!EdgeKinds.Contains(edge.Kind, StringComparer.Ordinal))
            {
                return "A dependency calls, reads, writes, runs on, or feeds.";
            }

            if (!edges.Add((edge.From, edge.To, edge.Kind)))
            {
                return "A dependency is declared twice.";
            }

            if (!Criticality(edge.Criticality))
            {
                return "Criticality is critical, normal, or low.";
            }

            if (edge.Note is { Length: > _maxNote })
            {
                return "A note holds up to 500 characters.";
            }
        }

        return null;
    }

    /// <summary>Whether a text is a map ID: a known kind, an environment (maybe empty), and a name.</summary>
    /// <param name="id">The text.</param>
    /// <returns><see langword="true"/> for a map ID.</returns>
    public static bool IsId(string? id)
    {
        var parts = id?.Split(':', 3);

        return parts is { Length: 3 }
            && Kinds.Contains(parts[0], StringComparer.Ordinal)
            && parts[2].Trim().Length is > 0 and <= 300;
    }

    // Which blocks can stand for which (ADR 0055): an agent, a host, a container, or a check is never another block.
    private static bool Fits(string id, string sameAs) => (Kind(id), Kind(sameAs)) switch
    {
        ("database", "database") => true,
        ("external", "service" or "external") => true,
        ("service", "service") => true,
        _ => false,
    };

    private static string Kind(string id) => id.Split(':', 2)[0];

    private static bool Criticality(string? value) =>
        value is null || Criticalities.Contains(value, StringComparer.Ordinal);
}
