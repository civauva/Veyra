using Veyra.Query.Resources;

namespace Veyra.Query.Things;

/// <summary>The kind and health chips of Inventory's list (ADR 0058); the controller has checked each.</summary>
/// <param name="Kinds">The kinds chosen; every kind when empty.</param>
/// <param name="Health">The health chips chosen, as on the resource lists.</param>
internal sealed record ThingListFilter(IReadOnlySet<string> Kinds, ResourceHealthFilter Health)
{
    /// <summary>Whether a kind stays in the list.</summary>
    /// <param name="kind">The kind.</param>
    /// <returns><see langword="true"/> when it was chosen, or when none was.</returns>
    public bool Keeps(string kind) => Kinds.Count == 0 || Kinds.Contains(kind);
}
