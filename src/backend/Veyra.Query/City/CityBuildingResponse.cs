namespace Veyra.Query.City;

/// <summary>
/// One block standing on its lot (ADR 0052). Its figures, state, and links are the node's in the model, by
/// <see cref="NodeId"/>; a ghost has no node.
/// </summary>
/// <param name="NodeId">The block's node ID.</param>
/// <param name="Name">Its name.</param>
/// <param name="Kind">Its kind, which gives the building's shape.</param>
/// <param name="District">The district it stands in.</param>
/// <param name="Lot">Its lot in the district, from 0, three to a row.</param>
/// <param name="X">The lot's left corner, in tiles; the lot is two tiles square.</param>
/// <param name="Y">The lot's back corner, in tiles.</param>
/// <param name="Floors">From 2 to 8, from its calls per second on a log scale.</param>
/// <param name="Lit">The share of lit windows, from 0.15 to 0.9: its calls against the busiest block's.</param>
/// <param name="Ghost">Whether it was seen in the last 7 days but not in the window.</param>
/// <param name="Pinned">Whether someone pinned it to its lot.</param>
public sealed record CityBuildingResponse(
    string NodeId,
    string Name,
    string Kind,
    string District,
    int Lot,
    double X,
    double Y,
    int Floors,
    double Lit,
    bool Ghost,
    bool Pinned);
