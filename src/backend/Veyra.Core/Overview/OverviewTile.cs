namespace Veyra.Core.Overview;

/// <summary>One tile on an Overview board (ADR 0046): which tile, the size it is shown at, and its height.</summary>
/// <param name="Tile">The tile's ID from <see cref="OverviewTileCatalog.Tiles"/>, such as <c>activity</c>.</param>
/// <param name="Size">One of the sizes the tile is made for, such as <c>wide</c>.</param>
/// <param name="Height">
/// Its height as a share of the visible page, one of <see cref="OverviewTileCatalog.Heights"/> such as <c>half</c>
/// (ADR 0050); <see langword="null"/> for the height its row gives it, as before heights.
/// </param>
/// <param name="Query">
/// The log query of a pinned tile, with what it counts, such as <c>service:orders | count by Tenant</c> (ADR 0060
/// section 8); <see langword="null"/> for every other tile.
/// </param>
public sealed record OverviewTile(string Tile, string Size, string? Height = null, string? Query = null);
