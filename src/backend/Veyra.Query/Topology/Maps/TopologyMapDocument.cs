namespace Veyra.Query.Topology.Maps;

/// <summary>
/// A topology map as people keep it (ADR 0078): its zones, blocks, and lines, saved whole with a version, so two
/// people editing it cannot overwrite each other. Telemetry never changes it.
/// </summary>
/// <param name="Id">The map's ID, for life.</param>
/// <param name="Name">Its name, such as "Production platform"; unique.</param>
/// <param name="Zones">Its zones: boxes with a name and a kind.</param>
/// <param name="Blocks">Its blocks, each in a zone or none, linked to a real block or drawn only.</param>
/// <param name="Lines">Its lines between blocks.</param>
/// <param name="Dismissed">
/// The suggestions dismissed on this map, as the dependency map's line IDs (<c>from-&gt;to</c>), so they are not
/// suggested again.
/// </param>
/// <param name="Version">The version read; a save from an older one is refused.</param>
/// <param name="SavedBy">Who saved it last, or null before anyone did.</param>
/// <param name="SavedAt">When it was saved last, or null before anyone did.</param>
public sealed record TopologyMapDocument(
    string Id,
    string Name,
    IReadOnlyList<TopologyZone> Zones,
    IReadOnlyList<TopologyMapBlock> Blocks,
    IReadOnlyList<TopologyMapLine> Lines,
    IReadOnlyList<string>? Dismissed = null,
    long Version = 0,
    string? SavedBy = null,
    DateTimeOffset? SavedAt = null);
