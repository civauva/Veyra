namespace Veyra.Query.Topology;

/// <summary>
/// A frame around the nodes of one host, system, or environment on the map, and a district of the city (ADR 0043,
/// ADR 0052).
/// </summary>
/// <param name="Id"><c>host:name</c>, the system's ID, or <c>environment:name</c>.</param>
/// <param name="Kind"><c>host</c>, <c>system</c>, or <c>environment</c>.</param>
/// <param name="Name">The host, system, or environment.</param>
/// <param name="NodeIds">The nodes in it.</param>
/// <param name="Criticality">A system's criticality, or <see langword="null"/>.</param>
/// <param name="Warnings">How many of its nodes have a warning open.</param>
/// <param name="Cautions">How many of its nodes have a caution open, and no warning.</param>
/// <param name="Calm">How many of its nodes have no alert open.</param>
/// <param name="State">
/// A host's own worst open alert, <c>ok</c>, <c>caution</c>, or <c>warning</c>; <see langword="null"/> for a system or
/// an environment.
/// </param>
/// <param name="Alerts">How many alerts are open on a host itself.</param>
public sealed record TopologyGroupResponse(
    string Id,
    string Kind,
    string Name,
    IReadOnlyList<string> NodeIds,
    string? Criticality = null,
    int Warnings = 0,
    int Cautions = 0,
    int Calm = 0,
    string? State = null,
    int Alerts = 0);
