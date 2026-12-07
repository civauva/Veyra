namespace Veyra.Query.Logs.Keeping;

/// <summary>A keep rule as an Admin saves it (ADR 0060, section 7).</summary>
/// <param name="Id">The rule's id, or null for a new rule.</param>
/// <param name="Query">The lines it keeps, in the query language.</param>
/// <param name="Days">How long it keeps them, 15 to 400 days.</param>
public sealed record LogKeepRuleInput(Guid? Id, string Query, int Days);
