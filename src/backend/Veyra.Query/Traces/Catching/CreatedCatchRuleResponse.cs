namespace Veyra.Query.Traces.Catching;

/// <summary>A catch rule just made (ADR 0086).</summary>
/// <param name="Rule">The rule.</param>
/// <param name="Link">
/// For a rule of one browser, the link that opens the app and marks that browser tab, shown once; null otherwise.
/// </param>
public sealed record CreatedCatchRuleResponse(CatchRuleResponse Rule, string? Link);
