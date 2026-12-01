namespace Veyra.Query.City;

/// <summary>A block a read found, and the district it belongs in under the grouping (ADR 0052).</summary>
/// <param name="NodeId">The block's node ID.</param>
/// <param name="District">The district: a group's ID, <c>none</c>, or <c>outside</c>.</param>
/// <param name="Name">Its name.</param>
/// <param name="Kind">Its kind.</param>
/// <param name="Environment">Its environment, or <see langword="null"/>.</param>
internal sealed record CityPlacement(string NodeId, string District, string Name, string Kind, string? Environment);
