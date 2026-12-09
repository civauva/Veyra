namespace Veyra.Query.Topology;

/// <summary>The map of a window: who depends on whom (VEY-125, ADR 0043).</summary>
/// <param name="From">The start of the window.</param>
/// <param name="To">The end of the window.</param>
/// <param name="Nodes">The blocks.</param>
/// <param name="Edges">The dependencies.</param>
/// <param name="Groups">The hosts, systems, and environments, as frames and districts.</param>
/// <param name="Focus">With a focus, the block's blast radius and suspects; otherwise <see langword="null"/>.</param>
/// <param name="Summary">The map in one line.</param>
/// <param name="Hidden">Blocks someone hid: left out of the nodes and edges, listed for the screen's tray.</param>
/// <param name="MayEdit">Whether the person asking may edit the topology: Editors and Admins.</param>
/// <param name="Path">
/// With a path asked for, the chain from an entry block to the node and on along its failing dependencies (ADR 0052);
/// otherwise <see langword="null"/>.
/// </param>
/// <param name="GroupPlaces">
/// Where the groups of the model stand and how large they are, per grouping, for both the map and the city (VEY-224):
/// only those of the groups answered, and the blocks in no group or outside.
/// </param>
/// <param name="BlockPlaces">Where the blocks answered stand inside their groups, per grouping (VEY-224).</param>
public sealed record TopologyResponse(
    DateTimeOffset From,
    DateTimeOffset To,
    IReadOnlyList<TopologyNodeResponse> Nodes,
    IReadOnlyList<TopologyEdgeResponse> Edges,
    IReadOnlyList<TopologyGroupResponse> Groups,
    TopologyFocusResponse? Focus,
    TopologySummaryResponse Summary,
    IReadOnlyList<TopologyHiddenResponse>? Hidden = null,
    bool MayEdit = false,
    IReadOnlyList<string>? Path = null,
    IReadOnlyList<Catalog.TopologyGroupPlace>? GroupPlaces = null,
    IReadOnlyList<Catalog.TopologyBlockPlace>? BlockPlaces = null);
