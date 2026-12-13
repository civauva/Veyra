using Veyra.Query.Things.Api;

namespace Veyra.Query.Overview.Headline.Api;

/// <summary>Every thing watched in the environment, for the ring of the Overview's hero (ADR 0081).</summary>
/// <param name="Total">How many things are watched.</param>
/// <param name="Healthy">How many are healthy and reporting.</param>
/// <param name="Warning">How many have a warning open and none critical.</param>
/// <param name="Critical">How many have a critical alert open.</param>
/// <param name="Silent">How many stopped reporting, whatever their alerts.</param>
/// <param name="Things">The things, worst first, at most <see cref="HeadlineBuilder.RingMost"/>, for the ring's segments.</param>
public sealed record HeadlineRingResponse(
    int Total,
    int Healthy,
    int Warning,
    int Critical,
    int Silent,
    IReadOnlyList<ThingListItemResponse> Things);
