namespace Veyra.Core.Security;

/// <summary>
/// What a team hears of alerts (ADR 0065): the blocks it sees, and whether it may view Alerts at all. A channel for a
/// team hears only of incidents with an alert in this scope, and only names what the team sees (ADR 0047).
/// </summary>
/// <param name="Id">The team's ID.</param>
/// <param name="Name">Its name, for the Notifications screen.</param>
/// <param name="Scope">The environments and blocks it sees, with its systems resolved as they are now.</param>
/// <param name="MayViewAlerts">
/// Whether the team may open Alerts. A team that may not hears nothing, as its people would not see the incident.
/// </param>
public sealed record TeamAudience(Guid Id, string Name, ReadScope Scope, bool MayViewAlerts);
