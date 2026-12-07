using Veyra.Query.Topology;

namespace Veyra.Query.City;

/// <summary>
/// The city of a window, from <c>GET /api/v1/city</c> (ADR 0052): the topology's one model, and where each part of it
/// stands in the city.
/// </summary>
/// <param name="Model">The model, as <c>GET /api/v1/topology</c> answers it for the same request.</param>
/// <param name="Group">The grouping of the districts: <c>system</c>, <c>host</c>, or <c>environment</c>.</param>
/// <param name="Districts">
/// The districts in the grouping's order, then the blocks in no group, then the outside.
/// </param>
/// <param name="Buildings">Every block on its lot, and the ghosts.</param>
/// <param name="Streets">The calls between districts, and the alleys inside them.</param>
/// <param name="Users">
/// Where the users come in: behind the first entry block; <see langword="null"/> without one.
/// </param>
/// <param name="LimitX">The city limits, in tiles: the outside stands beyond them.</param>
/// <param name="Width">The city's width with the outside, in tiles.</param>
/// <param name="Depth">The city's depth, in tiles.</param>
/// <param name="PathRoute">
/// The way of the model's path, from the users through each of its blocks; <see langword="null"/> without a path.
/// </param>
/// <param name="Criticals">The blocks with a critical alert open, in every district: on fire.</param>
/// <param name="Warnings">The blocks with a warning open, and no critical: glowing.</param>
/// <param name="Calm">The blocks with no alert open.</param>
public sealed record CityResponse(
    TopologyResponse Model,
    string Group,
    IReadOnlyList<CityDistrictResponse> Districts,
    IReadOnlyList<CityBuildingResponse> Buildings,
    IReadOnlyList<CityStreetResponse> Streets,
    CityPoint? Users,
    double LimitX,
    double Width,
    double Depth,
    IReadOnlyList<CityPoint>? PathRoute,
    int Criticals = 0,
    int Warnings = 0,
    int Calm = 0);
