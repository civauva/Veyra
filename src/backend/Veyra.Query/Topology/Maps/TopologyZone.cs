namespace Veyra.Query.Topology.Maps;

/// <summary>A zone of a topology map (ADR 0078): a named box, which may sit inside another.</summary>
/// <param name="Id">Its ID on the map.</param>
/// <param name="Name">Its name, such as "DMZ".</param>
/// <param name="Kind">What it stands for: <c>plain</c>, <c>environment</c>, <c>network</c>, or <c>system</c>.</param>
/// <param name="Parent">The zone it sits in, or null.</param>
/// <param name="X">Its left edge, in map units.</param>
/// <param name="Y">Its top edge, in map units.</param>
/// <param name="Width">Its width, in map units.</param>
/// <param name="Height">Its height, in map units.</param>
public sealed record TopologyZone(
    string Id,
    string Name,
    string Kind,
    string? Parent,
    double X,
    double Y,
    double Width,
    double Height);
