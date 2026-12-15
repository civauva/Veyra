using Veyra.Mcp.Calls;

namespace Veyra.Mcp.Api;

/// <summary>What AI agents did over a window, added up.</summary>
/// <param name="Calls">Calls made.</param>
/// <param name="Refused">Calls refused.</param>
/// <param name="Failed">Calls Veyra could not answer.</param>
/// <param name="Rows">Rows the agents got.</param>
/// <param name="Bytes">Bytes the agents got.</param>
/// <param name="Masked">Values masked.</param>
/// <param name="Agents">Per agent key, the most calls first.</param>
/// <param name="Tools">Per tool, the most calls first.</param>
/// <param name="Hours">Calls per hour with calls, oldest first.</param>
public sealed record AgentActivityTotalsResponse(
    long Calls,
    long Refused,
    long Failed,
    long Rows,
    long Bytes,
    long Masked,
    IReadOnlyList<AgentActivityGroupResponse> Agents,
    IReadOnlyList<AgentActivityGroupResponse> Tools,
    IReadOnlyList<AgentActivityHourResponse> Hours)
{
    internal static AgentActivityTotalsResponse From(AgentCallTotals totals) => new(
        totals.Calls,
        totals.Refused,
        totals.Failed,
        totals.Rows,
        totals.Bytes,
        totals.Masked,
        totals.Agents.Select(AgentActivityGroupResponse.From).ToList(),
        totals.Tools.Select(AgentActivityGroupResponse.From).ToList(),
        totals.Hours.Select(hour => new AgentActivityHourResponse(hour.Hour, hour.Calls, hour.Refused)).ToList());
}
