using Veyra.Core.Overview;

namespace Veyra.Access.Overview;

/// <summary>The board a person's Advanced Overview shows, and whose it is (ADR 0046).</summary>
/// <param name="Tiles">The tiles in board order, only those Veyra still knows.</param>
/// <param name="Source">Whether it is the person's own, the default, or Veyra's.</param>
internal sealed record OverviewLayout(IReadOnlyList<OverviewTile> Tiles, OverviewLayoutSource Source);
