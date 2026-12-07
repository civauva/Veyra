using Veyra.Core.Alerts;

namespace Veyra.Alerting.Routing;

/// <summary>An incident as one channel hears it (ADR 0065): only the alerts that count for it, and its level.</summary>
/// <param name="Alerts">The alerts that count for the channel, in the order they joined.</param>
/// <param name="Level">The worst of their levels the channel takes.</param>
internal sealed record HeardIncident(IReadOnlyList<AlertState> Alerts, AlertSeverity Level);
