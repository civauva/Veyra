using Veyra.Core.Alerts;

namespace Veyra.Alerting.Incidents;

/// <summary>An alert of an open incident, which a new alert may join when their blocks are related.</summary>
/// <param name="IncidentId">The incident.</param>
/// <param name="IncidentSeverity">The incident's severity, the worst of its alerts.</param>
/// <param name="Subject">What the alert is about.</param>
/// <param name="OpenedAt">When the alert opened.</param>
/// <param name="QuietSince">
/// When the incident became quiet, its alerts all ended (ADR 0064); <see langword="null"/> while one is open. A quiet
/// incident takes a related alert whenever it opened, until the incident resolves.
/// </param>
internal sealed record IncidentCandidate(
    Guid IncidentId,
    AlertSeverity IncidentSeverity,
    AlertSubject Subject,
    DateTimeOffset OpenedAt,
    DateTimeOffset? QuietSince = null);
