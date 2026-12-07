using Veyra.Core.Alerts;

namespace Veyra.Alerting.Routing;

/// <summary>An alert of an incident, with the worst level it reached, for deciding who hears it (ADR 0065).</summary>
/// <param name="Alert">The alert as it is now.</param>
/// <param name="Worst">
/// The worst level it reached: a channel told of it as Critical stays told, even after it eased.
/// </param>
internal sealed record IncidentMember(AlertState Alert, AlertSeverity Worst);
