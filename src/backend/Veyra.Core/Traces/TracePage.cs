namespace Veyra.Core.Traces;

/// <summary>A page of the trace list, in the order the query asked for.</summary>
/// <param name="Items">The traces.</param>
/// <param name="Next">Where the next page starts, or <see langword="null"/> when this is the last.</param>
/// <param name="NewestRead">
/// How many of the newest traces of the window the page was chosen among, when the order or a filter reads only those
/// (<see cref="TraceQuery.ReadsNewest"/>); <see langword="null"/> when the whole window was read.
/// </param>
public sealed record TracePage(IReadOnlyList<TraceSummary> Items, TraceListCursor? Next, int? NewestRead = null);
