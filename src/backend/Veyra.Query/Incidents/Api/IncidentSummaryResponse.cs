namespace Veyra.Query.Incidents.Api;

/// <summary>
/// An incident's row and strip (ADR 0058), in the shape of a thing's: its name, state, and who acknowledged it, and the
/// things in it with the likely cause first. The page words its line from the counts and the cause's leading alert.
/// </summary>
/// <param name="Id">The incident's ID.</param>
/// <param name="Key">Its key, such as <c>INC-42</c>.</param>
/// <param name="Title">Its name: the headline of its first alert, or of the worst one that joined later.</param>
/// <param name="State"><c>open</c>, <c>acknowledged</c>, or <c>resolved</c>.</param>
/// <param name="Health"><c>Critical</c>, <c>Warning</c>, or <c>Ok</c>: the worst of its open alerts.</param>
/// <param name="Environment">The environment of its alerts, or null when they name none.</param>
/// <param name="OpenedAt">When its first alert opened.</param>
/// <param name="ResolvedAt">When its last alert resolved; null while any is open.</param>
/// <param name="AcknowledgedAt">When someone acknowledged it; null when nobody has.</param>
/// <param name="AcknowledgedBy">Who acknowledged it, by name; null when nobody has.</param>
/// <param name="Criticals">How many of its alerts are open critical alerts.</param>
/// <param name="Warnings">How many of its alerts are open warnings.</param>
/// <param name="CauseReason">
/// Why the first thing is the likely cause: <c>depended-on</c> when the most other things of the incident depend on it,
/// or <c>first-alert</c> when none depends on another and its alert opened first.
/// </param>
/// <param name="Things">The things, the likely cause first, then those that depend on the most others, then worst first.</param>
public sealed record IncidentSummaryResponse(
    Guid Id,
    string Key,
    string Title,
    string State,
    string Health,
    string? Environment,
    DateTimeOffset OpenedAt,
    DateTimeOffset? ResolvedAt,
    DateTimeOffset? AcknowledgedAt,
    string? AcknowledgedBy,
    int Criticals,
    int Warnings,
    string CauseReason,
    IReadOnlyList<IncidentThingResponse> Things);
