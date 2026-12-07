using Veyra.Query.Topology;

namespace Veyra.Query.City;

/// <summary>
/// Lays the topology's one model out as a city (ADR 0052): a district per group, two to a row, with a lot for each
/// block, the outside beyond the city limits, the calls between districts as streets, and the path of an alert. The
/// model is not changed: the city only says where its parts stand. Pure logic, tested without a database.
/// </summary>
internal static class CityLayout
{
    /// <summary>Lots across a plot.</summary>
    public const int LotsWide = 3;

    /// <summary>A plot's width in tiles: three lots of two tiles and half a tile each side.</summary>
    public const double PlotWidth = 1 + (LotsWide * 2);

    /// <summary>The width of a street between plots, in tiles.</summary>
    public const double StreetWidth = 2;

    /// <summary>Districts in a row.</summary>
    public const int PerRow = 2;

    /// <summary>The groupings a city may have, the first the default.</summary>
    public static IReadOnlyList<string> Groupings { get; } = ["system", "host", "environment"];

    private static readonly string[] _severity = ["ok", "degraded", "failing"];

    /// <summary>The district a block belongs in under a grouping.</summary>
    /// <param name="node">The block.</param>
    /// <param name="group">The grouping.</param>
    /// <returns>A group's ID, <c>none</c>, or <c>outside</c> for a block outside the estate.</returns>
    public static string DistrictOf(TopologyNodeResponse node, string group)
    {
        ArgumentNullException.ThrowIfNull(node);

        if (node.Kind == "external")
        {
            return "outside";
        }

        return group switch
        {
            "host" => node.Host is null ? "none" : $"host:{node.Host}",
            "environment" => node.Environment is null ? "none" : $"environment:{node.Environment}",
            _ => node.System ?? "none",
        };
    }

    /// <summary>
    /// The blocks of a model and their districts, in the model's order, for <see cref="CityLots.Assign"/>.
    /// </summary>
    /// <param name="model">The model.</param>
    /// <param name="group">The grouping.</param>
    /// <returns>One placement per block.</returns>
    public static IReadOnlyList<CityPlacement> Placements(TopologyResponse model, string group)
    {
        ArgumentNullException.ThrowIfNull(model);

        return
        [
            .. model.Nodes.Select(node => new CityPlacement(
                node.Id,
                DistrictOf(node, group),
                node.Name,
                node.Kind,
                node.Environment)),
        ];
    }

    /// <summary>Builds the city.</summary>
    /// <param name="model">The model, without a focus.</param>
    /// <param name="group">The grouping: <c>system</c>, <c>host</c>, or <c>environment</c>.</param>
    /// <param name="lots">
    /// Every lot to draw: the model's blocks, and the ghosts of blocks seen lately that the person sees.
    /// </param>
    /// <param name="simple">Whether it is for the Simple view: streets without rates.</param>
    /// <returns>The city.</returns>
    public static CityResponse Build(TopologyResponse model, string group, IReadOnlyList<CityLot> lots, bool simple)
    {
        ArgumentNullException.ThrowIfNull(model);
        ArgumentNullException.ThrowIfNull(lots);

        var nodes = model.Nodes.ToDictionary(node => node.Id, StringComparer.Ordinal);
        var lotOf = lots
            .GroupBy(lot => lot.NodeId, StringComparer.Ordinal)
            .ToDictionary(lots => lots.Key, lots => lots.First(), StringComparer.Ordinal);

        // The districts: the grouping's groups in their order, then the blocks in none. A host with an alert of its
        // own is a district even with no block on it, so its fire has a place.
        var kind = Groupings.Contains(group) ? group : Groupings[0];
        var groups = model.Groups
            .Where(one => one.Kind == kind)
            .Where(one => kind != "host" || one.NodeIds.Count > 0 || one.State is "critical" or "warning")
            .Select(one => (one.Id, one.Kind, one.Name, one.State, one.Criticality))
            .ToList();

        if (lotOf.Values.Any(lot => lot.District == "none"))
        {
            groups.Add(("none", "none", NoneName(kind), null, null));
        }

        // Plots, two to a row: each three lots wide and a row of lots deep for every three blocks.
        var plots = new List<CityDistrictResponse>();
        var y = 0d;

        foreach (var row in groups.Chunk(PerRow))
        {
            var depths = row.Select(one => PlotDepth(lotOf.Values, one.Id)).ToList();
            var rowDepth = depths.Max();
            var street = y + rowDepth + 1;

            for (var at = 0; at < row.Length; at++)
            {
                var one = row[at];
                var (criticals, warnings, calm) = Counts(lotOf.Values.Where(lot => lot.District == one.Id), nodes);
                plots.Add(new CityDistrictResponse(
                    one.Id,
                    one.Kind,
                    one.Name,
                    at * (PlotWidth + StreetWidth),
                    y,
                    PlotWidth,
                    depths[at],
                    street,
                    criticals,
                    warnings,
                    calm,
                    one.State,
                    one.Criticality));
            }

            y += rowDepth + StreetWidth;
        }

        var width = plots.Count == 0 ? PlotWidth : plots.Max(plot => plot.X + plot.Width);
        var depth = Math.Max(y - StreetWidth, 1);
        var limitX = width + 1.5;

        // The outside: one lot after another beyond the city limits.
        var outsideLots = lotOf.Values.Where(lot => lot.District == "outside").ToList();
        var outsideDepth = Math.Max(3, (outsideLots.Count == 0 ? 0 : outsideLots.Max(lot => lot.Lot) + 1) * 3d);
        var (outCriticals, outWarnings, outCalm) = Counts(outsideLots, nodes);
        plots.Add(new CityDistrictResponse(
            "outside",
            "outside",
            "Outside",
            limitX + 0.5,
            0,
            3,
            outsideDepth,
            null,
            outCriticals,
            outWarnings,
            outCalm,
            null,
            null));

        var districts = plots.ToDictionary(plot => plot.Id, StringComparer.Ordinal);

        // The buildings: each on its lot, as tall as its calls and as lit.
        var busiest = model.Nodes.Max(node => node.CallsPerSecond) ?? 0;
        var buildings = lotOf.Values
            .Where(lot => districts.ContainsKey(lot.District))
            .Select(lot =>
            {
                var plot = districts[lot.District];
                var (x, lotY) = lot.District == "outside"
                    ? (plot.X, 0.5 + (lot.Lot * 3d))
                    : (plot.X + 0.5 + (lot.Lot % LotsWide * 2), plot.Y + 0.5 + (lot.Lot / LotsWide * 2));
                var node = nodes.GetValueOrDefault(lot.NodeId);
                var calls = node?.CallsPerSecond;

                return new CityBuildingResponse(
                    lot.NodeId,
                    node?.Name ?? lot.Name,
                    node?.Kind ?? lot.Kind,
                    lot.District,
                    lot.Lot,
                    x,
                    lotY,
                    Floors(calls),
                    Lit(calls, busiest),
                    node is null,
                    lot.Pinned);
            })
            .OrderBy(building => building.District == "outside" ? 1 : 0)
            .ThenBy(building => plots.FindIndex(plot => plot.Id == building.District))
            .ThenBy(building => building.Lot)
            .ToList();
        var standing = buildings.ToDictionary(building => building.NodeId, StringComparer.Ordinal);

        var streets = Streets(model, standing, districts, limitX, simple);

        // The users come in behind the first entry block, from the street at the back of its row.
        var entry = buildings.FirstOrDefault(building =>
            nodes.TryGetValue(building.NodeId, out var node) && node.Column == "entry");
        var users = entry is null ? null : new CityPoint(entry.X + 1, districts[entry.District].Y - 1.5);

        return new CityResponse(
            model,
            kind,
            plots,
            buildings,
            streets,
            users,
            limitX,
            limitX + 4,
            Math.Max(depth, outsideDepth),
            PathRoute(model.Path, standing, districts, nodes, users, limitX),
            plots.Sum(plot => plot.Criticals),
            plots.Sum(plot => plot.Warnings),
            plots.Sum(plot => plot.Calm));
    }

    // From 2 to 8 floors: a block without calls is low, and a busy one tall, on a log scale.
    private static int Floors(double? calls) =>
        calls is { } value ? (int)Math.Clamp(Math.Round(1.4 + (Math.Log10(value + 1) * 2.1)), 2, 8) : 2;

    // The share of lit windows: the block's calls against the busiest block's, on a log scale.
    private static double Lit(double? calls, double busiest) =>
        calls is { } value && busiest > 0
            ? Math.Round(0.15 + (0.75 * Math.Log10(value + 1) / Math.Log10(busiest + 1)), 3)
            : 0.15;

    private static double PlotDepth(IEnumerable<CityLot> lots, string district)
    {
        var most = lots.Where(lot => lot.District == district).Select(lot => lot.Lot).DefaultIfEmpty(0).Max();

        return 1 + ((most / LotsWide) + 1) * 2d;
    }

    private static (int Criticals, int Warnings, int Calm) Counts(
        IEnumerable<CityLot> lots,
        Dictionary<string, TopologyNodeResponse> nodes)
    {
        var states = lots
            .Select(lot => nodes.GetValueOrDefault(lot.NodeId)?.State)
            .Where(state => state is not null)
            .ToList();

        return (states.Count(state => state == "critical"), states.Count(state => state == "warning"),
            states.Count(state => state == "ok"));
    }

    private static string NoneName(string group) => group switch
    {
        "host" => "No host",
        "environment" => "No environment",
        _ => "No system",
    };

    // The calls between districts added up into streets, and the calls inside one as alleys. Agents' reads and the
    // runs-on lines are not calls: the kiosk stands beside its database, and a block stands in its host's district.
    private static List<CityStreetResponse> Streets(
        TopologyResponse model,
        Dictionary<string, CityBuildingResponse> standing,
        Dictionary<string, CityDistrictResponse> districts,
        double limitX,
        bool simple)
    {
        var streets = new List<CityStreetResponse>();
        var calls = model.Edges
            .Where(edge => edge.Source != "agents" && edge.Kind != "runs-on")
            .Where(edge => standing.ContainsKey(edge.From) && standing.ContainsKey(edge.To))
            .ToList();

        foreach (var pair in calls.GroupBy(edge => (standing[edge.From].District, standing[edge.To].District)))
        {
            var (from, to) = pair.Key;

            if (from == to && from != "outside")
            {
                streets.AddRange(pair.Select(edge => Street(
                    $"alley:{edge.Id}",
                    "alley",
                    from,
                    to,
                    [edge],
                    Route(standing[edge.From], standing[edge.To], districts, limitX),
                    simple)));
                continue;
            }

            streets.Add(Street(
                $"street:{from}->{to}",
                "street",
                from,
                to,
                [.. pair],
                Route(districts[from], districts[to], limitX),
                simple));
        }

        return streets;
    }

    private static CityStreetResponse Street(
        string id,
        string kind,
        string from,
        string to,
        List<TopologyEdgeResponse> edges,
        List<CityPoint> route,
        bool simple)
    {
        var measured = edges.Where(edge => edge.CallsPerSecond is not null).ToList();
        double? calls = measured.Count == 0 ? null : measured.Sum(edge => edge.CallsPerSecond!.Value);
        double? errors = calls is > 0
            ? measured.Sum(edge => edge.CallsPerSecond!.Value * (edge.ErrorRatio ?? 0)) / calls
            : null;
        var health = edges.Select(edge => Array.IndexOf(_severity, edge.Health)).Max();

        return new CityStreetResponse(
            id,
            kind,
            from,
            to,
            [.. edges.Select(edge => edge.Id)],
            simple ? null : calls,
            simple ? null : errors,
            _severity[Math.Max(0, health)],
            route);
    }

    private static CityPoint Centre(CityBuildingResponse building) => new(building.X + 1, building.Y + 1);

    // From one building to another: along the lane in front of the lot inside one district, or out to the front street
    // and along the streets to the other district; the outside along the city limits.
    private static List<CityPoint> Route(
        CityBuildingResponse from,
        CityBuildingResponse to,
        Dictionary<string, CityDistrictResponse> districts,
        double limitX)
    {
        var (start, end) = (Centre(from), Centre(to));

        if (from.District == to.District && from.District != "outside")
        {
            var lane = from.Y + 2;

            return [start, new(start.X, lane), new(end.X, lane), end];
        }

        var origin = districts[from.District];
        var target = districts[to.District];

        if (origin.Street is not { } street)
        {
            return target.Street is { } front
                ? [start, new(limitX, start.Y), new(limitX, front), new(end.X, front), end]
                : [start, new(limitX, start.Y), new(limitX, end.Y), end];
        }

        var leave = new CityPoint(start.X, street);

        if (target.Street is null)
        {
            return [start, leave, new(limitX, street), new(limitX, end.Y), end];
        }

        return [start, .. Way(leave, target, end.X), end];
    }

    // The calls of one district to another, from the middle of its front street.
    private static List<CityPoint> Route(
        CityDistrictResponse origin,
        CityDistrictResponse target,
        double limitX)
    {
        if (origin.Street is not { } street)
        {
            return target.Street is { } front
                ? [new(limitX, target.Y + 1.5), new(limitX, front), new(Middle(target), front)]
                : [];
        }

        var gate = new CityPoint(Middle(origin), street);

        return target.Street is null ? [gate, new(limitX, street)] : Way(gate, target, Middle(target));
    }

    private static double Middle(CityDistrictResponse district) => district.X + (district.Width / 2);

    // Along the grid of streets from a point on one street to the street beside a target district, ending above
    // toX: straight along it when the target's row has that street in front or behind it, else down the street
    // between the plots beside the target and along the target's front street.
    private static List<CityPoint> Way(CityPoint from, CityDistrictResponse target, double toX)
    {
        var front = target.Street!.Value;

        if (Math.Abs(from.Y - front) < 0.01 || Math.Abs(from.Y - (target.Y - 1)) < 0.01)
        {
            return [from, new(toX, from.Y)];
        }

        var side = from.X > target.X + target.Width ? target.X + target.Width + 1 : target.X - 1;

        return [from, new(side, from.Y), new(side, front), new(toX, front)];
    }

    // The path of an alert: from the users to its first block, then from block to block.
    private static List<CityPoint>? PathRoute(
        IReadOnlyList<string>? path,
        Dictionary<string, CityBuildingResponse> standing,
        Dictionary<string, CityDistrictResponse> districts,
        Dictionary<string, TopologyNodeResponse> nodes,
        CityPoint? users,
        double limitX)
    {
        var stops = (path ?? []).Where(standing.ContainsKey).Select(id => standing[id]).ToList();

        if (stops.Count == 0)
        {
            return null;
        }

        var route = new List<CityPoint>();

        if (users is not null && nodes.TryGetValue(stops[0].NodeId, out var first) && first.Column == "entry")
        {
            route.Add(users);
        }

        route.Add(Centre(stops[0]));

        for (var at = 1; at < stops.Count; at++)
        {
            route.AddRange(Route(stops[at - 1], stops[at], districts, limitX).Skip(1));
        }

        return route;
    }
}
