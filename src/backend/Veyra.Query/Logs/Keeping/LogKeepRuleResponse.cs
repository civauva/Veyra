namespace Veyra.Query.Logs.Keeping;

/// <summary>A keep rule (ADR 0060, section 7).</summary>
/// <param name="Id">The rule's id.</param>
/// <param name="Query">The lines it keeps.</param>
/// <param name="Days">How long it keeps them.</param>
public sealed record LogKeepRuleResponse(Guid Id, string Query, int Days);
