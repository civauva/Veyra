namespace Veyra.Query.Topology.Catalog;

/// <summary>A dependency telemetry cannot see, drawn by hand (ADR 0043).</summary>
/// <param name="From">The block that depends.</param>
/// <param name="To">The block it depends on; it may be one nobody has seen, such as <c>external::adyen.com</c>.</param>
/// <param name="Kind"><c>calls</c>, <c>reads</c>, <c>writes</c>, <c>runs-on</c>, or <c>feeds</c>.</param>
/// <param name="Criticality"><c>critical</c>, <c>normal</c>, <c>low</c>, or <see langword="null"/>.</param>
/// <param name="Note">Why it is there, or <see langword="null"/>.</param>
public sealed record TopologyDeclaredEdge(
    string From,
    string To,
    string Kind,
    string? Criticality,
    string? Note);
