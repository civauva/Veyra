namespace Veyra.Query.City;

/// <summary>
/// The calls from one district to another, added up into one street, or the calls between two blocks of one district,
/// an alley (ADR 0052).
/// </summary>
/// <param name="Id">Unique in the city.</param>
/// <param name="Kind"><c>street</c> between districts, or <c>alley</c> inside one.</param>
/// <param name="From">The district the calls leave.</param>
/// <param name="To">The district they go to.</param>
/// <param name="Edges">The model's edges it carries.</param>
/// <param name="CallsPerSecond">
/// Its calls per second added up; <see langword="null"/> without calls, or in Simple.
/// </param>
/// <param name="ErrorRatio">
/// The share of those calls that failed; <see langword="null"/> without calls, or in Simple.
/// </param>
/// <param name="Health">The worst of its edges: <c>ok</c>, <c>degraded</c>, or <c>failing</c>.</param>
/// <param name="Route">Its way along the streets, in tiles.</param>
public sealed record CityStreetResponse(
    string Id,
    string Kind,
    string From,
    string To,
    IReadOnlyList<string> Edges,
    double? CallsPerSecond,
    double? ErrorRatio,
    string Health,
    IReadOnlyList<CityPoint> Route);
