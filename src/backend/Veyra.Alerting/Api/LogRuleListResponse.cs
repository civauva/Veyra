namespace Veyra.Alerting.Api;

/// <summary>The alert rules on log queries the person sees, and how many Veyra keeps at most.</summary>
/// <param name="Rules">The rules, by name.</param>
/// <param name="Limit">The most rules Veyra keeps; a new one is refused past it.</param>
public sealed record LogRuleListResponse(IReadOnlyList<LogRuleResponse> Rules, int Limit);
