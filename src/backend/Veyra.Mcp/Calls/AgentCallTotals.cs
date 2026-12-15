namespace Veyra.Mcp.Calls;

/// <summary>What AI agents did over a window, added up for the monitor (ADR 0084).</summary>
/// <param name="Calls">Calls made.</param>
/// <param name="Refused">Calls refused.</param>
/// <param name="Failed">Calls Veyra could not answer.</param>
/// <param name="Rows">Rows the agents got.</param>
/// <param name="Bytes">Bytes the agents got.</param>
/// <param name="Masked">Values masked.</param>
/// <param name="Agents">Per agent key, the most calls first.</param>
/// <param name="Tools">Per tool, the most calls first.</param>
/// <param name="Hours">Calls per hour, oldest first, only hours with calls.</param>
internal sealed record AgentCallTotals(
    long Calls,
    long Refused,
    long Failed,
    long Rows,
    long Bytes,
    long Masked,
    IReadOnlyList<AgentCallGroup> Agents,
    IReadOnlyList<AgentCallGroup> Tools,
    IReadOnlyList<AgentCallHour> Hours);

/// <summary>The calls of one agent key or one tool over a window.</summary>
/// <param name="Key">The key's ID, or the tool's name.</param>
/// <param name="Name">The key's name, or the tool's name.</param>
/// <param name="Calls">Calls made.</param>
/// <param name="Refused">Calls refused or failed.</param>
/// <param name="Bytes">Bytes the agent got.</param>
/// <param name="Masked">Values masked.</param>
/// <param name="LastAt">The latest call.</param>
internal sealed record AgentCallGroup(
    string Key,
    string Name,
    long Calls,
    long Refused,
    long Bytes,
    long Masked,
    DateTimeOffset LastAt);

/// <summary>The calls of one hour.</summary>
/// <param name="Hour">The hour's start.</param>
/// <param name="Calls">Calls made.</param>
/// <param name="Refused">Calls refused or failed.</param>
internal sealed record AgentCallHour(DateTimeOffset Hour, long Calls, long Refused);
