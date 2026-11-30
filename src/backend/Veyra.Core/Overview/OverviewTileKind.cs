namespace Veyra.Core.Overview;

/// <summary>A tile the Overview can show, and the sizes it was designed and tested for (ADR 0046).</summary>
/// <param name="Id">The tile's ID, as layouts and the Overview's read name it.</param>
/// <param name="Sizes">The sizes it is made for; the first is the one a newly added tile gets.</param>
/// <param name="AdvancedOnly">Whether only the Advanced view shows it, as Veyra's own plumbing.</param>
public sealed record OverviewTileKind(string Id, IReadOnlyList<string> Sizes, bool AdvancedOnly);
