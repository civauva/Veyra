namespace Veyra.Query.Logs.Keeping;

/// <summary>A drop rule as an Admin saves it (ADR 0060, section 7).</summary>
/// <param name="Id">The rule's id, or null for a new rule.</param>
/// <param name="Query">The lines it drops, in the query language.</param>
/// <param name="Enabled">Whether it drops lines now; a rule that is off is kept but drops nothing.</param>
public sealed record LogDropRuleInput(Guid? Id, string Query, bool Enabled);
