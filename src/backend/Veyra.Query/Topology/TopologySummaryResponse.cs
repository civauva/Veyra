namespace Veyra.Query.Topology;

/// <summary>The map in one line, for the Simple view (ADR 0043).</summary>
/// <param name="Nodes">The blocks on the map.</param>
/// <param name="Healthy">Those without an open alert.</param>
/// <param name="DegradedEdges">The calls degraded or failing.</param>
/// <param name="WorstEdge">The worst of them in words, such as <c>orders-api → orders-db · 4.2% errors</c>.</param>
public sealed record TopologySummaryResponse(int Nodes, int Healthy, int DegradedEdges, string? WorstEdge);
