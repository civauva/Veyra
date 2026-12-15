namespace Veyra.Query.Traces.Api;

/// <summary>One action of a browser app (ADR 0086), with where its time went for a typical click and a slow one.</summary>
/// <param name="Action">The action's name, as its click span names it.</param>
/// <param name="Route">The page it was clicked on, as a route template, when the span says.</param>
/// <param name="Traces">How many of its click traces were read.</param>
/// <param name="Clicks">
/// How many clicks those traces stand for: a trace kept at 5% stands for twenty. Clicks kept because they failed, were
/// slow, or were caught count once.
/// </param>
/// <param name="Enough">Whether it had enough counted clicks, 20, for a split.</param>
/// <param name="P50">The average split of the clicks around the median, or null without enough clicks.</param>
/// <param name="P95">The average split of the clicks from the 90th to the 99th percentile, or null.</param>
/// <param name="SlowestTraceId">Its slowest click read, to open.</param>
/// <param name="SlowestStart">When that click happened, so its trace opens on its day.</param>
public sealed record ActionResponse(
    string Action,
    string? Route,
    int Traces,
    double Clicks,
    bool Enough,
    SplitShareResponse? P50,
    SplitShareResponse? P95,
    string SlowestTraceId,
    DateTimeOffset SlowestStart);
