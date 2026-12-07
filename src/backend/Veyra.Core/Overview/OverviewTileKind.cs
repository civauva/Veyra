namespace Veyra.Core.Overview;

/// <summary>A tile the Overview can show, and the sizes it was designed and tested for (ADR 0046).</summary>
/// <param name="Id">The tile's ID, as layouts and the Overview's read name it.</param>
/// <param name="Sizes">The sizes it is made for; the first is the one a newly added tile gets.</param>
/// <param name="AdvancedOnly">Whether only the Advanced view shows it, as Veyra's own plumbing.</param>
/// <param name="Heights">
/// The heights it may be given as a share of the page (ADR 0050); empty for a tile that always fits its content.
/// </param>
/// <param name="Pinned">
/// Whether it is pinned from the screen it shows, with that screen's query, instead of added on Customize; a board may
/// hold it once per query.
/// </param>
public sealed record OverviewTileKind(
    string Id,
    IReadOnlyList<string> Sizes,
    bool AdvancedOnly,
    IReadOnlyList<string> Heights,
    bool Pinned = false);
