using Veyra.Core.Overview;

namespace Veyra.Access.Api;

/// <summary>The board a person's Advanced Overview shows, and what Customize may put on it (ADR 0046).</summary>
/// <param name="Tiles">The tiles in board order.</param>
/// <param name="Source">
/// Whose board it is: <c>own</c>, saved by the person; <c>default</c>, set by an Admin; or <c>veyra</c>, Veyra's own.
/// </param>
/// <param name="Catalog">Every tile and the sizes it is made for, in the order Add a tile lists them.</param>
/// <param name="Most">The most tiles a board holds.</param>
public sealed record OverviewLayoutResponse(
    IReadOnlyList<OverviewTile> Tiles,
    string Source,
    IReadOnlyList<OverviewTileKind> Catalog,
    int Most);
