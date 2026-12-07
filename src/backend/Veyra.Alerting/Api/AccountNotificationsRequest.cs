using Veyra.Alerting.Routing;

namespace Veyra.Alerting.Api;

/// <summary>The signed-in person's own emails as they choose them (ADR 0065).</summary>
/// <param name="Enabled">Whether they get email at all.</param>
/// <param name="About">What they follow, or everything their teams see.</param>
/// <param name="SendCritical">Whether Critical incidents are sent.</param>
/// <param name="SendWarning">Whether Warning incidents are sent.</param>
/// <param name="SendResolved">Whether they hear that an incident they were told of resolved.</param>
/// <param name="QuietHours">
/// Their quiet hours, read in their account's time zone, or UTC when it names none; <see langword="null"/> for none.
/// </param>
public sealed record AccountNotificationsRequest(
    bool Enabled,
    NotifyAbout About,
    bool SendCritical,
    bool SendWarning,
    bool SendResolved,
    PersonalQuietHours? QuietHours);
