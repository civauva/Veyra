namespace Veyra.Query.Routes.Api;

/// <summary>What a request waited on: one target of its calls, added up.</summary>
/// <param name="Kind"><c>service</c> (another service answered), <c>host</c>, or <c>database</c>.</param>
/// <param name="Target">
/// The other service's operation, the host, or the statement (masked when the person's teams hide SQL text and the
/// call carried no <c>db.query.summary</c>, ADR 0047).
/// </param>
/// <param name="Service">The service that answered, for <c>service</c>.</param>
/// <param name="Calls">How many calls.</param>
/// <param name="Ms">How long they took together.</param>
public sealed record RequestWaitResponse(string Kind, string Target, string? Service, int Calls, double Ms);
