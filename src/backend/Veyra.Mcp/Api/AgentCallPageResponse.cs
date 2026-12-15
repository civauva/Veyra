namespace Veyra.Mcp.Api;

/// <summary>A page of calls.</summary>
/// <param name="Items">The calls, newest first.</param>
/// <param name="NextCursor">The cursor of the next page; null on the last.</param>
public sealed record AgentCallPageResponse(IReadOnlyList<AgentCallResponse> Items, string? NextCursor);
