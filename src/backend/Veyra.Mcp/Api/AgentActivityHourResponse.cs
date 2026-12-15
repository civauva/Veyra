namespace Veyra.Mcp.Api;

/// <summary>The calls of one hour.</summary>
/// <param name="Hour">The hour's start.</param>
/// <param name="Calls">Calls made.</param>
/// <param name="Refused">Calls refused or failed.</param>
public sealed record AgentActivityHourResponse(DateTimeOffset Hour, long Calls, long Refused);
