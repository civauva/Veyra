using Veyra.Query.Things.Api;

namespace Veyra.Query.Overview.Api;

/// <summary>
/// What needs you on the Simple Overview (ADR 0082): every thing of every kind with an open critical alert or warning,
/// or that went silent, worst first, as Inventory lists it in Simple (ADR 0058); and how many more are fine.
/// </summary>
/// <param name="Total">How many things need you, however many rows the tile shows.</param>
/// <param name="Items">The worst of them, as many as the tile has room for, each as Inventory's row.</param>
/// <param name="Fine">
/// How many things of each kind are fine, for the line that leads to their lists; null for a kind whose area the
/// person may not view.
/// </param>
public sealed record OverviewNeedsYouResponse(
    int Total,
    IReadOnlyList<ThingListItemResponse> Items,
    ThingCountsResponse Fine);
