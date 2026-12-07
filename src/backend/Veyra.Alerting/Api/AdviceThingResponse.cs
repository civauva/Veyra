namespace Veyra.Alerting.Api;

/// <summary>How many rows of the Advice list one thing has (ADR 0067), for Simple and the thing filter.</summary>
/// <param name="Thing">The thing's ID, <c>kind:environment:name</c>.</param>
/// <param name="Kind">The thing's kind.</param>
/// <param name="Environment">The thing's environment; empty for a host, database server, or container.</param>
/// <param name="Name">The thing's name as a person knows it.</param>
/// <param name="Count">How many rows it has under the filters other than the thing.</param>
public sealed record AdviceThingResponse(string Thing, string Kind, string Environment, string Name, int Count);
