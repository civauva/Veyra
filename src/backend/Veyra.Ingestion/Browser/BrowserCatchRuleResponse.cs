namespace Veyra.Ingestion.Browser;

/// <summary>An active catch rule as browsers are served it (ADR 0086); a click it matches is traced.</summary>
/// <param name="Id">The rule's ID, which the click's span carries as <c>veyra.catch</c>.</param>
/// <param name="Action">The action it catches, or null for any.</param>
/// <param name="Route">The page it catches clicks on, or null for any.</param>
/// <param name="CodeHash">
/// For a rule of one browser, the SHA-256 hash of its catch code: only a browser holding the code matches. Null for
/// every visitor.
/// </param>
/// <param name="SlowerThanMs">Catch only clicks slower than this, when set.</param>
/// <param name="FailedOnly">Whether to catch only clicks that failed.</param>
public sealed record BrowserCatchRuleResponse(
    Guid Id,
    string? Action,
    string? Route,
    string? CodeHash,
    int? SlowerThanMs,
    bool FailedOnly);
