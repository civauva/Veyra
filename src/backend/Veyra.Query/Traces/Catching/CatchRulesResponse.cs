namespace Veyra.Query.Traces.Catching;

/// <summary>A browser app's catch rules (ADR 0086): the active ones and those that ended in the last day.</summary>
/// <param name="Rules">The rules, the newest first.</param>
/// <param name="Active">How many still catch.</param>
/// <param name="MaxActive">How many may catch at once.</param>
/// <param name="BrowserApp">Whether the service is a browser app, which is the only kind that can have rules.</param>
public sealed record CatchRulesResponse(
    IReadOnlyList<CatchRuleResponse> Rules,
    int Active,
    int MaxActive,
    bool BrowserApp);
