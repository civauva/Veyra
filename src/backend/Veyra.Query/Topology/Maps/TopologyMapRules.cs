namespace Veyra.Query.Topology.Maps;

/// <summary>What a topology map must be to be saved (ADR 0078), so every map a page draws is whole and bounded.</summary>
internal static class TopologyMapRules
{
    /// <summary>The most zones a map holds.</summary>
    public const int MaxZones = 200;

    /// <summary>The most blocks a map holds.</summary>
    public const int MaxBlocks = 1_000;

    /// <summary>The most lines a map holds.</summary>
    public const int MaxLines = 3_000;

    /// <summary>The longest name or ID.</summary>
    public const int MaxName = 200;

    /// <summary>The longest note.</summary>
    public const int MaxNote = 1_000;

    /// <summary>The smallest a block may be drawn, in map units (ADR 0080).</summary>
    public const double MinBlockWidth = 120;

    /// <summary>The lowest a block may be drawn, in map units.</summary>
    public const double MinBlockHeight = 60;

    /// <summary>The widest a block may be drawn, in map units.</summary>
    public const double MaxBlockWidth = 600;

    /// <summary>The tallest a block may be drawn, in map units.</summary>
    public const double MaxBlockHeight = 400;

    /// <summary>The kinds a zone may have.</summary>
    public static readonly IReadOnlySet<string> ZoneKinds = new HashSet<string>(
        ["plain", "environment", "network", "system"],
        StringComparer.Ordinal);

    /// <summary>The kinds a block may have.</summary>
    public static readonly IReadOnlySet<string> BlockKinds = new HashSet<string>(
        ["service", "database", "host", "outside", "check", "network", "user", "vendor", "other"],
        StringComparer.Ordinal);

    /// <summary>The kinds a line may have.</summary>
    public static readonly IReadOnlySet<string> LineKinds = new HashSet<string>(
        ["calls", "reads", "sends", "depends"],
        StringComparer.Ordinal);

    private static readonly HashSet<string> _criticalities = new(["critical", "normal", "low"], StringComparer.Ordinal);

    /// <summary>What is wrong with a map, in words for the person saving it, or null when it may be saved.</summary>
    /// <param name="map">The map.</param>
    /// <returns>The first problem found, or null.</returns>
    public static string? Problem(TopologyMapDocument map)
    {
        ArgumentNullException.ThrowIfNull(map);

        if (Named(map.Name, "The map") is { } name)
        {
            return name;
        }

        if (map.Zones.Count > MaxZones || map.Blocks.Count > MaxBlocks || map.Lines.Count > MaxLines)
        {
            return $"A map holds at most {MaxZones} zones, {MaxBlocks} blocks, and {MaxLines} lines.";
        }

        var zones = new HashSet<string>(StringComparer.Ordinal);

        foreach (var zone in map.Zones)
        {
            if ((Named(zone.Id, "A zone's ID") ?? Named(zone.Name, "A zone")) is { } problem)
            {
                return problem;
            }

            if (!zones.Add(zone.Id))
            {
                return $"Two zones have the ID '{zone.Id}'.";
            }

            if (!ZoneKinds.Contains(zone.Kind))
            {
                return $"The zone '{zone.Name}' has no kind Veyra knows: '{zone.Kind}'.";
            }

            if (!Finite(zone.X, zone.Y) || !(zone.Width > 0) || !(zone.Height > 0) || !Finite(zone.Width, zone.Height))
            {
                return $"The zone '{zone.Name}' needs a place and a size.";
            }
        }

        foreach (var zone in map.Zones.Where(zone => zone.Parent is not null))
        {
            if (!zones.Contains(zone.Parent!) || Circular(map.Zones, zone))
            {
                return $"The zone '{zone.Name}' sits in a zone that is not on the map, or in itself.";
            }
        }

        var blocks = new HashSet<string>(StringComparer.Ordinal);
        var links = new HashSet<string>(StringComparer.Ordinal);

        foreach (var block in map.Blocks)
        {
            if ((Named(block.Id, "A block's ID") ?? Named(block.Name, "A block")) is { } problem)
            {
                return problem;
            }

            if (!blocks.Add(block.Id))
            {
                return $"Two blocks have the ID '{block.Id}'.";
            }

            if (!BlockKinds.Contains(block.Kind))
            {
                return $"The block '{block.Name}' has no kind Veyra knows: '{block.Kind}'.";
            }

            if (block.Link is { } link && (link.Length > MaxName || !links.Add(link)))
            {
                return $"The block '{block.Name}' is linked to a block another one on this map already stands for.";
            }

            if (block.Zone is { } zone && !zones.Contains(zone))
            {
                return $"The block '{block.Name}' is in a zone that is not on the map.";
            }

            if (!Finite(block.X, block.Y))
            {
                return $"The block '{block.Name}' needs a place.";
            }

            if (!Within(block.Width, MinBlockWidth, MaxBlockWidth) || !Within(block.Height, MinBlockHeight, MaxBlockHeight))
            {
                return $"The block '{block.Name}' must be {MinBlockWidth} to {MaxBlockWidth} wide and {MinBlockHeight} to {MaxBlockHeight} high.";
            }

            if (Settled(block.Criticality, block.Note, block.Name) is { } detail)
            {
                return detail;
            }
        }

        var lines = new HashSet<string>(StringComparer.Ordinal);

        foreach (var line in map.Lines)
        {
            if (Named(line.Id, "A line's ID") is { } problem)
            {
                return problem;
            }

            if (!lines.Add(line.Id))
            {
                return $"Two lines have the ID '{line.Id}'.";
            }

            if (!blocks.Contains(line.From) || !blocks.Contains(line.To) || line.From == line.To)
            {
                return "A line must join two different blocks on the map.";
            }

            if (!LineKinds.Contains(line.Kind))
            {
                return $"A line has no kind Veyra knows: '{line.Kind}'.";
            }

            if (Settled(line.Criticality, line.Note, "a line") is { } detail)
            {
                return detail;
            }
        }

        if ((map.Dismissed?.Count ?? 0) > MaxLines)
        {
            return "A map keeps at most 3000 dismissed suggestions.";
        }

        // A dismissed suggestion names a line of the dependency map: two block IDs.
        return map.Dismissed?.Any(one => string.IsNullOrEmpty(one) || one.Length > (MaxName * 2) + 2) == true
            ? "A dismissed suggestion names one line of the dependency map."
            : null;
    }

    private static string? Named(string? text, string what) =>
        string.IsNullOrWhiteSpace(text) ? $"{what} needs a name."
        : text.Length > MaxName ? $"{what}'s name is longer than {MaxName} characters."
        : null;

    private static string? Settled(string? criticality, string? note, string what) =>
        criticality is not null && !_criticalities.Contains(criticality)
            ? $"The criticality of {what} must be critical, normal, or low."
            : note is { Length: > MaxNote }
                ? $"The note of {what} is longer than {MaxNote} characters."
                : null;

    private static bool Finite(double one, double other) => double.IsFinite(one) && double.IsFinite(other);

    // A size not given is the standard card's; one given must be a number between the bounds.
    private static bool Within(double? size, double least, double most) =>
        size is not { } value || (double.IsFinite(value) && value >= least && value <= most);

    // Whether following a zone's parents comes back to it.
    private static bool Circular(IReadOnlyList<TopologyZone> zones, TopologyZone start)
    {
        var byId = zones.ToDictionary(zone => zone.Id, StringComparer.Ordinal);
        var seen = new HashSet<string>(StringComparer.Ordinal) { start.Id };

        for (var parent = start.Parent; parent is not null; parent = byId.GetValueOrDefault(parent)?.Parent)
        {
            if (!seen.Add(parent))
            {
                return true;
            }
        }

        return false;
    }
}
