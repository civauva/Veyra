namespace Veyra.Alerting.Notifications;

/// <summary>The incident part of a message about an incident, as webhook receivers read it (ADR 0064).</summary>
/// <param name="Id">The incident's ID.</param>
/// <param name="Key">Its key, such as <c>INC-42</c>.</param>
/// <param name="Title">Its title now: the headline of its worst alert.</param>
/// <param name="Severity"><c>critical</c> or <c>warning</c>.</param>
/// <param name="State">
/// <c>open</c>, <c>acknowledged</c>, or <c>resolved</c>. A quiet incident is open: it resolves only when its quiet
/// period passes.
/// </param>
/// <param name="Environment">The environment of its alerts, if they name one.</param>
/// <param name="OpenedAt">When its first alert opened.</param>
/// <param name="AcknowledgedBy">Who acknowledged it, by name; <see langword="null"/> when nobody has.</param>
/// <param name="ResolvedAt">When it resolved; <see langword="null"/> while it is open.</param>
/// <param name="Url">The incident's page, when Veyra knows its public address.</param>
/// <param name="AcknowledgeUrl">
/// The page that asks a signed-in Editor to acknowledge it. Opening it changes nothing, because mail scanners and link
/// previews open links too.
/// </param>
/// <param name="IgnoreUrl">The page that asks a signed-in Editor to ignore its alerts for 1 hour.</param>
internal sealed record IncidentDocument(
    Guid Id,
    string Key,
    string Title,
    string Severity,
    string State,
    string? Environment,
    DateTimeOffset OpenedAt,
    string? AcknowledgedBy,
    DateTimeOffset? ResolvedAt,
    Uri? Url,
    Uri? AcknowledgeUrl,
    Uri? IgnoreUrl);
