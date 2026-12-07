namespace Veyra.Query.Logs.Keeping;

/// <summary>A drop rule and what it dropped (ADR 0060, section 7).</summary>
/// <param name="Id">The rule's id.</param>
/// <param name="Query">The lines it drops.</param>
/// <param name="Enabled">Whether it drops lines now.</param>
/// <param name="DroppedLastHour">Lines it dropped in the last hour, counted in memory since Veyra started.</param>
public sealed record LogDropRuleResponse(Guid Id, string Query, bool Enabled, long DroppedLastHour);
