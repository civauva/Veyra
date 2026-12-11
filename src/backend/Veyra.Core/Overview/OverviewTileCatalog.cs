using Veyra.Core.LogQueries;
using Veyra.Core.Security;

namespace Veyra.Core.Overview;

/// <summary>
/// The tiles of the Overview board and the sizes each is made for (ADR 0046). A layout names only these: the module
/// that keeps layouts checks a saved one against it, and the Overview's read builds the parts of the tiles it names.
/// </summary>
/// <remarks>
/// A size is a span on the board's grid of 12 columns: <c>small</c> 4 columns, <c>medium</c> 6, <c>wide</c> 8,
/// <c>full</c> 12, each one row high; <c>tall</c> 4 columns, <c>large</c> 8, and <c>fullTall</c> 12, each two rows
/// high. A tile offers only the sizes its content was designed and tested for, so no tile ever meets a size that
/// breaks it. A tile may also have a height as a share of the visible page (ADR 0050), the same steps for every tile
/// whose content fills its box; the figures fit their content and take none. The dependency map and the data flow read
/// their own endpoints, so they add no part to the Overview's read.
/// </remarks>
public static class OverviewTileCatalog
{
    /// <summary>The most tiles one board holds.</summary>
    public const int Most = 16;

    /// <summary>The figures: services, hosts, databases, requests, errors, alerts, jobs, and availability.</summary>
    public const string Figures = "figures";

    /// <summary>The open alerts, worst first.</summary>
    public const string Needs = "needs";

    /// <summary>The HTTP requests and server errors over the window.</summary>
    public const string Activity = "activity";

    /// <summary>The log records, spans, and metric points that arrived over the window.</summary>
    public const string Ingestion = "ingestion";

    /// <summary>The services, worst first.</summary>
    public const string Applications = "applications";

    /// <summary>The hosts and containers, worst first.</summary>
    public const string Infrastructure = "infrastructure";

    /// <summary>The databases of every server, worst first.</summary>
    public const string Databases = "databases";

    /// <summary>The latest run of each job.</summary>
    public const string Pipelines = "pipelines";

    /// <summary>The uptime checks, down first, read by their own endpoint (ADR 0049).</summary>
    public const string Uptime = "uptime";

    /// <summary>The hosts' CPU, memory, and fullest disk over the window.</summary>
    public const string HostTrends = "hostTrends";

    /// <summary>Veyra's agents and their state.</summary>
    public const string Collectors = "collectors";

    /// <summary>The dependency map of ADR 0043, read by its own endpoint.</summary>
    public const string Topology = "topology";

    /// <summary>How telemetry flows through Veyra, ADR 0045, read by its own endpoint.</summary>
    public const string DataFlow = "dataFlow";

    /// <summary>
    /// A topology map people keep (ADR 0078), read by its own endpoint; the tile remembers which map in the browser.
    /// </summary>
    public const string TopologyMap = "topologyMap";

    /// <summary>
    /// A grouping of log lines pinned from Explore (ADR 0060 section 8), read by <c>GET /api/v1/logs/groups</c> with
    /// its query.
    /// </summary>
    public const string LogGroups = "logGroups";

    /// <summary>The longest query a pinned tile keeps.</summary>
    public const int LongestQuery = 1_000;

    /// <summary>
    /// The heights a tile may have, as a share of the visible page, lowest first (ADR 0050): a quarter, a third, half,
    /// two thirds, three quarters, and the whole page.
    /// </summary>
    public static IReadOnlyList<string> Heights { get; } =
        ["quarter", "third", "half", "twoThirds", "threeQuarters", "page"];

    /// <summary>Every tile, in the order the Add a tile list shows them.</summary>
    public static IReadOnlyList<OverviewTileKind> Tiles { get; } =
    [
        new(Figures, ["full", "medium"], AdvancedOnly: false, Heights: []),
        new(Needs, ["small", "medium", "tall"], AdvancedOnly: false, Heights),
        new(Activity, ["small", "medium", "wide", "full", "large"], AdvancedOnly: false, Heights),
        new(Applications, ["small", "medium", "wide", "tall"], AdvancedOnly: false, Heights),
        new(Infrastructure, ["small", "medium", "wide", "tall"], AdvancedOnly: false, Heights),
        new(Databases, ["small", "medium", "wide", "tall"], AdvancedOnly: false, Heights),
        new(Pipelines, ["small", "medium", "wide"], AdvancedOnly: false, Heights),
        new(Uptime, ["small", "medium", "wide", "tall"], AdvancedOnly: false, Heights),
        new(Ingestion, ["small", "medium", "wide"], AdvancedOnly: true, Heights),
        new(HostTrends, ["small", "medium", "wide"], AdvancedOnly: true, Heights),
        new(Collectors, ["small", "medium", "wide"], AdvancedOnly: true, Heights),
        // Fitted to their box and zoomed (VEY-138), so they come in half and two thirds as well.
        new(Topology, ["full", "medium", "wide", "large", "fullTall"], AdvancedOnly: true, Heights),
        new(DataFlow, ["full", "medium", "wide", "large", "fullTall"], AdvancedOnly: true, Heights),
        new(TopologyMap, ["full", "medium", "wide", "large", "fullTall"], AdvancedOnly: false, Heights),
        new(LogGroups, ["medium", "small", "wide", "full"], AdvancedOnly: false, Heights, Pinned: true),
    ];

    /// <summary>
    /// Veyra's own Advanced board, for anyone without a layout of their own when no Admin has set a default: the
    /// Overview as it was before tiles, in its three rows, then the dependency map and the data flow.
    /// </summary>
    public static IReadOnlyList<OverviewTile> VeyraBoard { get; } =
    [
        new(Figures, "full"),
        new(Needs, "small"),
        new(Activity, "small"),
        new(Ingestion, "small"),
        new(Applications, "small"),
        new(Infrastructure, "small"),
        new(Databases, "small"),
        new(Pipelines, "small"),
        new(HostTrends, "small"),
        new(Collectors, "small"),
        new(Topology, "fullTall"),
        new(DataFlow, "full"),
    ];

    private static readonly Dictionary<string, OverviewTileKind> _byId =
        Tiles.ToDictionary(tile => tile.Id, StringComparer.Ordinal);

    /// <summary>Finds a tile by its ID.</summary>
    /// <param name="id">The tile's ID; IDs are case-sensitive, as layouts store them.</param>
    /// <returns>The tile, or <see langword="null"/> when there is none by that ID.</returns>
    public static OverviewTileKind? Find(string id) => _byId.GetValueOrDefault(id);

    /// <summary>
    /// Whether a tile is open to a person (ADR 0047): one that reads beyond the Overview needs that area to view, the
    /// lists of applications and infrastructure the Metrics area's, the map, the flow, and the uptime checks their own;
    /// and a person kept
    /// to Simple gets no Advanced tile. A tile the catalogue does not know is closed.
    /// </summary>
    /// <param name="access">The person's access.</param>
    /// <param name="id">The tile's ID.</param>
    /// <returns>Whether it may be on their board.</returns>
    public static bool Opens(CallerAccess access, string id)
    {
        ArgumentNullException.ThrowIfNull(access);

        if (Find(id) is not { } kind || (kind.AdvancedOnly && access.SimpleOnly))
        {
            return false;
        }

        AccessArea? area = id switch
        {
            Applications or Infrastructure => AccessArea.Metrics,
            Topology => AccessArea.Topology,
            TopologyMap => AccessArea.TopologyMaps,
            DataFlow => AccessArea.DataFlow,
            Uptime => AccessArea.Uptime,
            LogGroups => AccessArea.Logs,
            _ => null,
        };

        return area is not { } needed || access.May(needed, AreaLevel.View);
    }

    /// <summary>
    /// Checks a layout someone saves: known tiles, each once, at sizes they are made for and heights they offer, at
    /// most 16.
    /// </summary>
    /// <param name="tiles">The tiles in board order.</param>
    /// <returns>What is wrong with the first tile that breaks a rule, in words; <see langword="null"/> when none does.</returns>
    public static string? Check(IReadOnlyList<OverviewTile> tiles)
    {
        ArgumentNullException.ThrowIfNull(tiles);

        if (tiles.Count > Most)
        {
            return $"A board holds at most {Most} tiles.";
        }

        var seen = new HashSet<string>(StringComparer.Ordinal);

        foreach (var tile in tiles)
        {
            if (Find(tile.Tile) is not { } kind)
            {
                return $"There is no tile called '{tile.Tile}'.";
            }

            if (!kind.Sizes.Contains(tile.Size, StringComparer.Ordinal))
            {
                return $"The tile '{tile.Tile}' comes in {string.Join(" or ", kind.Sizes)}, not {tile.Size}.";
            }

            if (tile.Height is { } height && !kind.Heights.Contains(height, StringComparer.Ordinal))
            {
                return kind.Heights.Count == 0
                    ? $"The tile '{tile.Tile}' fits its content and takes no height."
                    : $"The tile '{tile.Tile}' comes in heights {Words(kind.Heights)}, not {height}.";
            }

            if (QueryProblem(tile, kind) is { } wrong)
            {
                return wrong;
            }

            if (!seen.Add(Key(tile)))
            {
                return $"The tile '{tile.Tile}' is on the board twice.";
            }
        }

        return null;
    }

    /// <summary>
    /// The tiles of a stored layout that Veyra still knows, at sizes still offered, each once. A tile retired by a
    /// newer version is left out instead of failing the whole board, and a height no longer offered is dropped, so
    /// the tile takes its row's height.
    /// </summary>
    /// <param name="tiles">The stored tiles in board order.</param>
    /// <returns>The tiles to show, in the same order.</returns>
    public static IReadOnlyList<OverviewTile> KeepKnown(IEnumerable<OverviewTile> tiles)
    {
        ArgumentNullException.ThrowIfNull(tiles);

        var seen = new HashSet<string>(StringComparer.Ordinal);

        return
        [
            .. tiles
                .Where(tile => Find(tile.Tile) is { } kind
                    && kind.Sizes.Contains(tile.Size, StringComparer.Ordinal)
                    && QueryProblem(tile, kind) is null)
                .Where(tile => seen.Add(Key(tile)))
                .Take(Most)
                .Select(tile => HeightOffered(tile) ? tile : tile with { Height = null }),
        ];
    }

    /// <summary>
    /// What is wrong with a tile's query: a pinned tile needs a log query that counts, no longer than
    /// <see cref="LongestQuery"/>, and any other tile takes none.
    /// </summary>
    private static string? QueryProblem(OverviewTile tile, OverviewTileKind kind)
    {
        if (!kind.Pinned)
        {
            return tile.Query is null ? null : $"The tile '{tile.Tile}' takes no query.";
        }

        if (tile.Query is not { } query || LogQueryParser.Parse(query) is not { Error: null, Stage: not null })
        {
            return $"The tile '{tile.Tile}' needs a log query that counts, such as | count by service.";
        }

        return query.Length > LongestQuery
            ? $"The tile '{tile.Tile}' keeps a query of at most {LongestQuery:N0} characters."
            : null;
    }

    /// <summary>What makes a tile one of a kind on a board: its ID, and a pinned tile's query.</summary>
    private static string Key(OverviewTile tile) => tile.Query is { } query ? $"{tile.Tile} {query}" : tile.Tile;

    /// <summary>Whether a tile has no height, or one its kind still offers.</summary>
    private static bool HeightOffered(OverviewTile tile) =>
        tile.Height is not { } height || Find(tile.Tile)?.Heights.Contains(height, StringComparer.Ordinal) == true;

    /// <summary>A list in words, the last joined with "or": <c>a, b, or c</c>.</summary>
    private static string Words(IReadOnlyList<string> items) =>
        items.Count == 1 ? items[0] : $"{string.Join(", ", items.Take(items.Count - 1))}, or {items[^1]}";
}
