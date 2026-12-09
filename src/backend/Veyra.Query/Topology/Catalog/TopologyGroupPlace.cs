namespace Veyra.Query.Topology.Catalog;

/// <summary>
/// Where a group stands in one grouping's arrangement, and how large it is (VEY-224): the map draws it as a frame and
/// the city as a district, both from this one box, so moving it in either picture moves it in both.
/// </summary>
/// <param name="Grouping">The grouping it belongs to: <c>system</c>, <c>host</c>, or <c>environment</c>.</param>
/// <param name="Id">
/// The group, as the model names it: a system's ID, <c>host:&lt;name&gt;</c>, <c>environment:&lt;name&gt;</c>, or
/// <c>none</c> and <c>outside</c> for the blocks in no group and outside the estate.
/// </param>
/// <param name="X">Its left edge, in map units.</param>
/// <param name="Y">Its top edge, in map units.</param>
/// <param name="Width">Across, from <see cref="TopologyCatalogRules.LeastGroupWidth"/>, in map units.</param>
/// <param name="Height">Down, from <see cref="TopologyCatalogRules.LeastGroupHeight"/>, in map units.</param>
/// <param name="Label">
/// What an environment's group is called in both pictures, or <see langword="null"/> for its own name. A system is
/// renamed in the catalog's systems and a host by its display name (ADR 0072), so their places carry none.
/// </param>
public sealed record TopologyGroupPlace(
    string Grouping,
    string Id,
    double X,
    double Y,
    double Width,
    double Height,
    string? Label);
