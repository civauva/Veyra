namespace Veyra.Query.Topology.Maps;

/// <summary>A line of a topology map between two of its blocks (ADR 0078).</summary>
/// <param name="Id">Its ID on the map.</param>
/// <param name="From">The block it starts from.</param>
/// <param name="To">The block it goes to.</param>
/// <param name="Kind">What it stands for: <c>calls</c>, <c>reads</c>, <c>sends</c>, or <c>depends</c>.</param>
/// <param name="Criticality"><c>critical</c>, <c>normal</c>, <c>low</c>, or null.</param>
/// <param name="Note">Why it is there, or null.</param>
public sealed record TopologyMapLine(
    string Id,
    string From,
    string To,
    string Kind,
    string? Criticality = null,
    string? Note = null);
