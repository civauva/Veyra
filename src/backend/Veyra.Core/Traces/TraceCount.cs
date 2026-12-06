namespace Veyra.Core.Traces;

/// <summary>How many traces a window holds under a query's filters, for Explore's tab (ADR 0058).</summary>
/// <param name="Traces">How many traces the window holds.</param>
/// <param name="NewestRead">
/// How many of the newest traces of the window were counted among, when a filter reads only those
/// (<see cref="TraceQuery.ReadsNewest"/>) and the window held more; <see langword="null"/> when the whole window was
/// counted.
/// </param>
public sealed record TraceCount(int Traces, int? NewestRead);
