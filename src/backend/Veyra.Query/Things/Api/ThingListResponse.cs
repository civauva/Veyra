namespace Veyra.Query.Things.Api;

/// <summary>One page of Inventory's list of every thing (ADR 0058), worst first.</summary>
/// <param name="Counts">
/// How many things of each kind hold the other filters, for the kind chips; null for a kind whose area the person may
/// not view.
/// </param>
/// <param name="Total">How many things the whole list holds.</param>
/// <param name="Items">The page's things.</param>
/// <param name="Next">The cursor of the next page; null on the last page.</param>
public sealed record ThingListResponse(
    ThingCountsResponse Counts,
    int Total,
    IReadOnlyList<ThingListItemResponse> Items,
    string? Next);
