using Veyra.Alerting.Incidents;
using Veyra.Alerting.Routing;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Notifications;

/// <summary>An incident as it is when a message about it is sent, with every one of its alerts (ADR 0064).</summary>
/// <param name="Incident">The incident.</param>
/// <param name="Alerts">Its alerts, open and ended, in the order they joined.</param>
/// <param name="Worst">
/// The worst level each alert reached, by alert ID, so a channel that took a Critical still counts it once it calmed
/// (ADR 0065); an alert missing here counts at its level now.
/// </param>
internal sealed record IncidentSnapshot(
    Incident Incident,
    IReadOnlyList<AlertState> Alerts,
    IReadOnlyDictionary<Guid, AlertSeverity>? Worst = null)
{
    /// <summary>Its alerts with the worst level each reached, as routing reads them.</summary>
    public IReadOnlyList<IncidentMember> Members =>
    [
        .. Alerts.Select(alert => new IncidentMember(
            alert,
            Worst is not null && Worst.TryGetValue(alert.Id, out var worst) ? worst : alert.Severity)),
    ];
}
