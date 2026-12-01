namespace Veyra.Query.City;

/// <summary>
/// A point on the city's ground, in tiles: X runs along a row of districts, Y from the back to the front.
/// </summary>
/// <param name="X">Along the row.</param>
/// <param name="Y">From the back.</param>
public sealed record CityPoint(double X, double Y);
