namespace Veyra.Ingestion.Browser;

/// <summary>
/// What a browser app's pages read from <c>GET /browser/v1/config</c> (ADR 0086): which clicks to trace beyond failed
/// and slow ones, and the catch rules that are active.
/// </summary>
/// <param name="RefreshSeconds">How long the browser keeps this answer before it reads it again.</param>
/// <param name="DefaultRate">The share of clicks to trace of an action not in <paramref name="Rates"/>, 0 to 1.</param>
/// <param name="Rates">The share of clicks to trace per action, 0 to 1.</param>
/// <param name="Rules">The active catch rules.</param>
public sealed record BrowserConfigResponse(
    int RefreshSeconds,
    double DefaultRate,
    IReadOnlyDictionary<string, double> Rates,
    IReadOnlyList<BrowserCatchRuleResponse> Rules);
