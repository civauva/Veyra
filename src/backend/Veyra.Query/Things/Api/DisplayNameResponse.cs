namespace Veyra.Query.Things.Api;

/// <summary>A thing's display name (ADR 0072).</summary>
/// <param name="Kind"><c>service</c>, <c>host</c>, <c>database</c>, or <c>container</c>.</param>
/// <param name="Name">The thing's name as its telemetry spells it.</param>
/// <param name="DisplayName">The name people see first.</param>
public sealed record DisplayNameResponse(string Kind, string Name, string DisplayName);
