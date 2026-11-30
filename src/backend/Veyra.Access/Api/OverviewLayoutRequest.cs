using Veyra.Core.Overview;

namespace Veyra.Access.Api;

/// <summary>A board to save (ADR 0046).</summary>
/// <param name="Tiles">The tiles in board order, each with one of the sizes it is made for; 1 to 16.</param>
public sealed record OverviewLayoutRequest(IReadOnlyList<OverviewTile>? Tiles);
