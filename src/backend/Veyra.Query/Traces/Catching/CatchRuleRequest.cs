namespace Veyra.Query.Traces.Catching;

/// <summary>A catch rule to make on a browser app (ADR 0086).</summary>
/// <param name="Service">The browser app's service.</param>
/// <param name="Environment">The browser app's environment.</param>
/// <param name="Action">The action to catch; leave out for any.</param>
/// <param name="Route">The page to catch clicks on, as a route template; leave out for any.</param>
/// <param name="OnlyMine">
/// Whether to catch only the clicks of the browser opened with the rule's link; otherwise every visitor's.
/// </param>
/// <param name="SlowerThanMs">Catch only clicks slower than this, 1 to 600,000 milliseconds; leave out for any.</param>
/// <param name="FailedOnly">Whether to catch only clicks that failed.</param>
/// <param name="MaxTraces">End after this many traces, 1 to 1,000; leave out to end only at its time.</param>
/// <param name="Minutes">How long it catches, 1 to 1,440 minutes; leave out for 30.</param>
public sealed record CatchRuleRequest(
    string? Service,
    string? Environment,
    string? Action,
    string? Route,
    bool OnlyMine,
    int? SlowerThanMs,
    bool FailedOnly,
    int? MaxTraces,
    int? Minutes);
