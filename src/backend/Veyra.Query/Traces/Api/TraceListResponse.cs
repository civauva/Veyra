namespace Veyra.Query.Traces.Api;

/// <summary>A page of the trace list, in the order asked for.</summary>
/// <param name="Items">The traces.</param>
/// <param name="NextCursor">The token for the next page, or <see langword="null"/> when this is the last.</param>
/// <param name="NewestRead">
/// How many of the newest traces of the window the page was chosen among, when the order or a filter is by span count
/// and the window held more (VEY-165, ADR 0057); <see langword="null"/> when the whole window was read.
/// </param>
public sealed record TraceListResponse(
    IReadOnlyList<TraceItemResponse> Items,
    string? NextCursor,
    int? NewestRead = null);
