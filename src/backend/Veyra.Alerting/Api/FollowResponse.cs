namespace Veyra.Alerting.Api;

/// <summary>A thing the signed-in person follows (ADR 0065).</summary>
/// <param name="Kind"><c>service</c>, <c>host</c>, <c>database</c>, <c>container</c>, or <c>check</c>.</param>
/// <param name="Environment">Its environment; empty for a thing whose telemetry names none.</param>
/// <param name="Name">
/// Its name as its page names it: for a database server its engine and server, for a container <c>host/name</c>, and
/// for an uptime check its ID.
/// </param>
public sealed record FollowResponse(string Kind, string Environment, string Name);
