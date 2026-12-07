using Veyra.Alerting.Routing;

namespace Veyra.Alerting.Api;

/// <summary>
/// The signed-in person's own emails (ADR 0065), sent to their account's address. Before they first save them, the
/// defaults: off, about what they follow, Critical, Warning, and resolutions, quiet from 22:00 until 07:00 and at
/// weekends.
/// </summary>
/// <param name="Enabled">Whether they get email at all.</param>
/// <param name="About">What they follow, or everything their teams see.</param>
/// <param name="SendCritical">Whether Critical incidents are sent.</param>
/// <param name="SendWarning">Whether Warning incidents are sent.</param>
/// <param name="SendResolved">Whether they hear that an incident they were told of resolved.</param>
/// <param name="QuietHours">Their quiet hours, in their account's time zone; <see langword="null"/> for none.</param>
public sealed record AccountNotificationsResponse(
    bool Enabled,
    NotifyAbout About,
    bool SendCritical,
    bool SendWarning,
    bool SendResolved,
    PersonalQuietHours? QuietHours);
