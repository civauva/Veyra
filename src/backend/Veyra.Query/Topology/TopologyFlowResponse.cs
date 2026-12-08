namespace Veyra.Query.Topology;

/// <summary>
/// A line of the map opened (ADR 0069): its ends, what it is, its figures, its steps, and its sample calls.
/// </summary>
/// <param name="Edge">The line's ID, as the map answers it.</param>
/// <param name="From">The block that calls.</param>
/// <param name="To">The block it calls.</param>
/// <param name="Kind">What the line is: <c>calls</c>, <c>reads</c>, <c>watches</c>, or a declared kind.</param>
/// <param name="Source">Where it comes from: <c>traces</c>, <c>agents</c>, <c>uptime</c>, or <c>declared</c>.</param>
/// <param name="Health">Its state: <c>ok</c>, <c>degraded</c>, or <c>failing</c>.</param>
/// <param name="Criticality">How critical someone said it is, or null.</param>
/// <param name="Note">Why someone said it is there, or null.</param>
/// <param name="Calls">How many calls it carried in the window.</param>
/// <param name="Errors">How many of them failed.</param>
/// <param name="P95Ms">Their 95th percentile, or null without calls.</param>
/// <param name="Before">The same figures for the window of equal length a day earlier.</param>
/// <param name="StepSeconds">How long each step is.</param>
/// <param name="Steps">The steps with calls, oldest first.</param>
/// <param name="Failed">Its failed calls, newest first, at most 20: one per minute.</param>
/// <param name="Slowest">Its slowest calls, at most 10, one per minute; null in the Simple view.</param>
public sealed record TopologyFlowResponse(
    string Edge,
    TopologyNodeResponse From,
    TopologyNodeResponse To,
    string Kind,
    string Source,
    string Health,
    string? Criticality,
    string? Note,
    long Calls,
    long Errors,
    double? P95Ms,
    TopologyFlowBeforeResponse Before,
    int StepSeconds,
    IReadOnlyList<TopologyFlowStepResponse> Steps,
    IReadOnlyList<TopologyFlowCallResponse> Failed,
    IReadOnlyList<TopologyFlowCallResponse>? Slowest);
