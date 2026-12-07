namespace Veyra.Alerting.Routing;

/// <summary>
/// A person's own emails as they chose them, or the defaults before they first saved them (ADR 0065).
/// </summary>
/// <param name="Enabled">Whether they get email at all.</param>
/// <param name="About">What they follow, or everything their teams see.</param>
/// <param name="SendCritical">Whether Critical incidents are sent.</param>
/// <param name="SendWarning">Whether Warning incidents are sent.</param>
/// <param name="SendResolved">Whether they hear that an incident they were told of resolved.</param>
/// <param name="Quiet">
/// Their quiet hours, with no zone, as their account's is used; <see langword="null"/> for none.
/// </param>
internal sealed record PersonalChoices(
    bool Enabled,
    NotifyAbout About,
    bool SendCritical,
    bool SendWarning,
    bool SendResolved,
    QuietHours? Quiet)
{
    /// <summary>
    /// The choices before a person first saves theirs: off, about what they follow, every level and resolutions, and
    /// quiet nights and weekends, so turning them on never wakes anyone for a Warning.
    /// </summary>
    public static PersonalChoices Defaults { get; } = new(
        Enabled: false,
        About: NotifyAbout.Following,
        SendCritical: true,
        SendWarning: true,
        SendResolved: true,
        Quiet: new QuietHours(new TimeOnly(22, 0), new TimeOnly(7, 0), null, Weekends: true));
}
