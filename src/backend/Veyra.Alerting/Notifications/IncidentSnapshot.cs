using Veyra.Alerting.Incidents;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Notifications;

/// <summary>An incident as it is when a message about it is sent, with every one of its alerts (ADR 0064).</summary>
/// <param name="Incident">The incident.</param>
/// <param name="Alerts">Its alerts, open and ended, in the order they joined.</param>
internal sealed record IncidentSnapshot(Incident Incident, IReadOnlyList<AlertState> Alerts);
