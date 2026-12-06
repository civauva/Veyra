namespace Veyra.Query.Explore.Api;

/// <summary>
/// How many records one of Explore's tabs holds for the query (ADR 0058): the total its own list reads, the histogram
/// for logs and the figures for traces.
/// </summary>
/// <param name="Count">How many match; for a count past its bound, how many were counted.</param>
/// <param name="More">
/// Whether more match than were counted, because the count stops at its bound (ADR 0057); the tab shows the count
/// with a plus, such as "3,200+".
/// </param>
/// <param name="Bound">The most the count reads, when it has a bound; <see langword="null"/> when it counts them all.</param>
public sealed record ExploreCountResponse(long Count, bool More, int? Bound);
