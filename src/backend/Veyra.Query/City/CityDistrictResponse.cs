namespace Veyra.Query.City;

/// <summary>
/// A district of the city (ADR 0052): one group of the grouping, the blocks in no group, or the outside beyond the
/// city limits.
/// </summary>
/// <param name="Id">The group's ID, <c>none</c>, or <c>outside</c>.</param>
/// <param name="Kind"><c>system</c>, <c>host</c>, <c>environment</c>, <c>none</c>, or <c>outside</c>.</param>
/// <param name="Name">The group's name, "No system", "No host", "No environment", or "Outside".</param>
/// <param name="X">The plot's left corner along the row, in tiles.</param>
/// <param name="Y">The plot's back corner, in tiles.</param>
/// <param name="Width">The plot's width, in tiles.</param>
/// <param name="Depth">The plot's depth, in tiles: a row of lots more for every three blocks.</param>
/// <param name="Street">The street in front of its row, in tiles; <see langword="null"/> for the outside.</param>
/// <param name="Criticals">How many of its blocks have a critical alert open.</param>
/// <param name="Warnings">How many have a warning open, and no critical.</param>
/// <param name="Calm">How many have no alert open.</param>
/// <param name="State">A host's own worst open alert, by host; otherwise <see langword="null"/>.</param>
/// <param name="Criticality">A system's criticality, or <see langword="null"/>.</param>
public sealed record CityDistrictResponse(
    string Id,
    string Kind,
    string Name,
    double X,
    double Y,
    double Width,
    double Depth,
    double? Street,
    int Criticals,
    int Warnings,
    int Calm,
    string? State,
    string? Criticality);
