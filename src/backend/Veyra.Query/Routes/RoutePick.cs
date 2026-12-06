namespace Veyra.Query.Routes;

/// <summary>
/// A window picked on an instrument inside the shared range (ADR 0058): it narrows the figures below it, never the
/// range itself.
/// </summary>
/// <param name="From">The start of the pick; the step it falls in is counted whole.</param>
/// <param name="To">The end of the pick.</param>
/// <param name="LowMs">
/// The shortest duration a heat map cell holds, in milliseconds, or null for every duration; only whole buckets of the
/// histograms from here up are counted.
/// </param>
/// <param name="HighMs">The longest duration a cell holds, in milliseconds, or null for no upper bound.</param>
internal sealed record RoutePick(DateTimeOffset From, DateTimeOffset To, double? LowMs = null, double? HighMs = null);
