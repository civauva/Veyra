namespace Veyra.Query.Topology.Catalog;

/// <summary>What someone set on one block of the map (ADR 0043).</summary>
/// <param name="Id">The block's map ID: <c>kind:environment:name</c>.</param>
/// <param name="System">The system it belongs to, or <see langword="null"/>.</param>
/// <param name="Criticality"><c>critical</c>, <c>normal</c>, <c>low</c>, or <see langword="null"/>.</param>
/// <param name="Pinned">Where it is pinned, or <see langword="null"/> to let the layout place it.</param>
/// <param name="Hidden">Whether it is hidden from the map.</param>
/// <param name="CityPinned">
/// Whether it is pinned to its lot in the city (ADR 0052): it keeps the lot for good, even unseen for longer than 7
/// days.
/// </param>
/// <param name="SameAs">
/// The map ID of the block it really is (ADR 0055), such as the server an agent reads for the address an application
/// reaches it by; <see langword="null"/> when it is itself. Its calls count for that block, and it is drawn no more.
/// </param>
/// <param name="Size">The size of its card on the map (VEY-169), or <see langword="null"/> for the card's own size.</param>
public sealed record TopologyNodeSetting(
    string Id,
    string? System,
    string? Criticality,
    TopologyPoint? Pinned,
    bool Hidden,
    bool CityPinned = false,
    string? SameAs = null,
    TopologySize? Size = null);
