namespace Veyra.Core.LogQueries;

/// <summary>The choice of indexed properties as Settings → Logs shows it (ADR 0063, section 5).</summary>
/// <param name="Indexed">The properties indexed, pinned and automatic, strongest first.</param>
/// <param name="Candidates">
/// Properties asked for and not indexed, best first: those that qualify, then the rest.
/// </param>
/// <param name="Forbidden">The properties an Admin forbade.</param>
/// <param name="Budget">How many properties may be indexed; 0 when only pinned ones are.</param>
/// <param name="Most">The most the budget may be.</param>
public sealed record LogPropertyReadout(
    IReadOnlyList<LogIndexedProperty> Indexed,
    IReadOnlyList<LogPropertyCandidate> Candidates,
    IReadOnlyList<LogPropertyForbidden> Forbidden,
    int Budget,
    int Most);
