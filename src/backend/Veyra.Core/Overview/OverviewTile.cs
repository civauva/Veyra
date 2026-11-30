namespace Veyra.Core.Overview;

/// <summary>One tile on an Overview board (ADR 0046): which tile, and the size it is shown at.</summary>
/// <param name="Tile">The tile's ID from <see cref="OverviewTileCatalog.Tiles"/>, such as <c>activity</c>.</param>
/// <param name="Size">One of the sizes the tile is made for, such as <c>wide</c>.</param>
public sealed record OverviewTile(string Tile, string Size);
