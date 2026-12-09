namespace Veyra.Query.Topology.Catalog;

/// <summary>
/// Where a block stands inside its group in one grouping's arrangement (VEY-224): its card on the map and its building
/// in the city. The place is measured from the group's corner, so a group carries its blocks when it moves, and it is
/// kept only while the block is still in that group.
/// </summary>
/// <param name="Grouping">The grouping it belongs to: <c>system</c>, <c>host</c>, or <c>environment</c>.</param>
/// <param name="Id">The block's node ID, <c>kind:environment:name</c>.</param>
/// <param name="Group">The group it was placed in, as <see cref="TopologyGroupPlace.Id"/> names groups.</param>
/// <param name="X">From the group's left edge to the card's, in map units.</param>
/// <param name="Y">From the group's top edge to the card's, in map units.</param>
public sealed record TopologyBlockPlace(string Grouping, string Id, string Group, double X, double Y);
