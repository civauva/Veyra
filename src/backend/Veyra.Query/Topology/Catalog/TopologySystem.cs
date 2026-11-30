namespace Veyra.Query.Topology.Catalog;

/// <summary>A system: blocks grouped by hand, such as Shop or Billing (ADR 0043).</summary>
/// <param name="Id">Its ID, chosen by the client that created it.</param>
/// <param name="Name">Its name, unique.</param>
/// <param name="Criticality"><c>critical</c>, <c>normal</c>, <c>low</c>, or <see langword="null"/>.</param>
public sealed record TopologySystem(string Id, string Name, string? Criticality);
