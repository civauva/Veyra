using Veyra.Mcp.Calls;

namespace Veyra.Mcp.Api;

/// <summary>The calls of one agent key or one tool over a window.</summary>
/// <param name="Key">The key's ID, or the tool's name.</param>
/// <param name="Name">The key's name, or the tool's name.</param>
/// <param name="Calls">Calls made.</param>
/// <param name="Refused">Calls refused or failed.</param>
/// <param name="Bytes">Bytes the agent got.</param>
/// <param name="Masked">Values masked.</param>
/// <param name="LastAt">The latest call.</param>
public sealed record AgentActivityGroupResponse(
    string Key,
    string Name,
    long Calls,
    long Refused,
    long Bytes,
    long Masked,
    DateTimeOffset LastAt)
{
    internal static AgentActivityGroupResponse From(AgentCallGroup group) => new(
        group.Key,
        group.Name,
        group.Calls,
        group.Refused,
        group.Bytes,
        group.Masked,
        group.LastAt);
}
