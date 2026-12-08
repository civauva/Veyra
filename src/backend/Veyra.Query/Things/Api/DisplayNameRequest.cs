namespace Veyra.Query.Things.Api;

/// <summary>Sets or clears a thing's display name (ADR 0072).</summary>
/// <param name="Kind"><c>service</c>, <c>host</c>, <c>database</c>, or <c>container</c>.</param>
/// <param name="Name">
/// The thing's name as its telemetry spells it; a database server's engine and server, such as
/// <c>microsoft.sql_server sql-prod-01</c>.
/// </param>
/// <param name="DisplayName">The name people see first; empty or null to clear it.</param>
public sealed record DisplayNameRequest(string Kind, string Name, string? DisplayName);
