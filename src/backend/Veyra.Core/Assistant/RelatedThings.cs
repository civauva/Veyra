namespace Veyra.Core.Assistant;

/// <summary>What belongs with a thing (ADR 0070): links to open, and the fixes of its open alerts.</summary>
/// <param name="Links">The links, each with why it belongs.</param>
/// <param name="Fixes">Per open alert on the thing, its rule's fix steps.</param>
public sealed record RelatedThings(IReadOnlyList<RelatedLink> Links, IReadOnlyList<RelatedFix> Fixes)
{
    /// <summary>Nothing related.</summary>
    public static RelatedThings None { get; } = new([], []);
}
