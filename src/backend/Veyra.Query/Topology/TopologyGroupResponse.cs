namespace Veyra.Query.Topology;

/// <summary>A frame around the nodes of one host or one system (ADR 0043).</summary>
/// <param name="Id"><c>host:name</c>, or the system's ID.</param>
/// <param name="Kind"><c>host</c> or <c>system</c>.</param>
/// <param name="Name">The host or system.</param>
/// <param name="NodeIds">The nodes in it.</param>
/// <param name="Criticality">A system's criticality, or <see langword="null"/>.</param>
public sealed record TopologyGroupResponse(
    string Id,
    string Kind,
    string Name,
    IReadOnlyList<string> NodeIds,
    string? Criticality = null);
