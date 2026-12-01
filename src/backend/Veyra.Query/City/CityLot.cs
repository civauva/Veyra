namespace Veyra.Query.City;

/// <summary>
/// A block's lot in the city of one grouping (ADR 0052), kept in <c>query.city_lot</c> so the city never moves.
/// </summary>
/// <param name="NodeId">The block's node ID, <c>kind:environment:name</c>.</param>
/// <param name="District">The district it stands in: a group's ID, <c>none</c>, or <c>outside</c>.</param>
/// <param name="Lot">Its lot in the district, from 0, three to a row.</param>
/// <param name="Name">Its name, so it can stand as a ghost once it is gone from the window.</param>
/// <param name="Kind">Its kind, for the ghost's shape.</param>
/// <param name="Environment">Its environment, so a ghost shows only to people who see it.</param>
/// <param name="SeenAt">When a read last found it.</param>
/// <param name="Pinned">Whether someone pinned it to its lot: then it is never moved or freed.</param>
internal sealed record CityLot(
    string NodeId,
    string District,
    int Lot,
    string Name,
    string Kind,
    string? Environment,
    DateTimeOffset SeenAt,
    bool Pinned = false);
