using Veyra.Core.LogQueries;

namespace Veyra.Query.Logs;

/// <summary>The choice of indexed properties, as Settings → Logs shows it (ADR 0063, section 5).</summary>
/// <param name="Items">The indexed properties: pinned first, then the most used.</param>
/// <param name="Candidates">
/// Properties queries asked for that are not indexed, best first: those that qualify and wait for room, then the rest.
/// </param>
/// <param name="Forbidden">The properties an Admin forbade.</param>
/// <param name="Budget">How many properties may be indexed, pinned ones first; 0 when only pinned ones are.</param>
/// <param name="Most">The most the budget may be.</param>
public sealed record LogPropertyListResponse(
    IReadOnlyList<LogPropertyResponse> Items,
    IReadOnlyList<LogPropertyCandidate> Candidates,
    IReadOnlyList<LogPropertyForbidden> Forbidden,
    int Budget,
    int Most);
