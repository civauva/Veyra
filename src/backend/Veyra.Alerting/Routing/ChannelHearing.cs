using Veyra.Alerting.Notifications;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Routing;

/// <summary>
/// Which alerts of an incident count for a channel, and the incident's level for it (ADR 0065). Pure, so every rule of
/// who hears what is tested without a database.
/// </summary>
/// <remarks>
/// An alert counts for a channel when its audience sees the alert's block, the alert is in one of the channel's areas,
/// a person who hears only what they follow follows its block, and it is at a level the channel takes. Only those
/// alerts are named to the channel, and the incident's level for it is the worst of them.
/// </remarks>
internal static class ChannelHearing
{
    /// <summary>Why a message was not sent: nothing in it is for the channel's audience now.</summary>
    public const string NothingForIt = "nothing in it is for this channel";

    /// <summary>Whether a channel's audience hears of an alert at all, whatever its level.</summary>
    /// <param name="route">The channel.</param>
    /// <param name="alert">The alert.</param>
    /// <returns>Whether the audience sees its block, in the channel's areas, and follows it if it must.</returns>
    public static bool Hears(ChannelRoute route, AlertState alert)
    {
        ArgumentNullException.ThrowIfNull(route);
        ArgumentNullException.ThrowIfNull(alert);

        if (route.Scope is not { } scope
            || !scope.SeesBlock(alert.Subject.Kind, alert.Environment, alert.Subject.Name))
        {
            return false;
        }

        if (route.Areas is { Count: > 0 } areas && !areas.Contains(AlertAreas.Of(alert.Rule, alert.Subject.Kind)))
        {
            return false;
        }

        return route.Follows is null || FollowedBlock.IsFollowed(route.Follows, alert);
    }

    /// <summary>Whether a channel takes a level. Advice is never sent (ADR 0061).</summary>
    /// <param name="route">The channel.</param>
    /// <param name="level">The level.</param>
    /// <returns>Whether it does.</returns>
    public static bool Takes(ChannelRoute route, AlertSeverity level)
    {
        ArgumentNullException.ThrowIfNull(route);

        return level switch
        {
            AlertSeverity.Critical => route.SendCritical,
            AlertSeverity.Warning => route.SendWarning,
            _ => false,
        };
    }

    /// <summary>Whether an alert at a level counts for a channel.</summary>
    /// <param name="route">The channel.</param>
    /// <param name="alert">The alert.</param>
    /// <param name="level">The level it is at.</param>
    /// <returns>Whether it does.</returns>
    public static bool Counts(ChannelRoute route, AlertState alert, AlertSeverity level) =>
        Takes(route, level) && Hears(route, alert);

    /// <summary>
    /// The level an alert of an incident counts at for a channel: Critical when it reached Critical and the channel
    /// takes it; otherwise Warning when it is or was a Warning and the channel takes that; none when it does not count.
    /// </summary>
    /// <param name="route">The channel.</param>
    /// <param name="member">The alert with the worst level it reached.</param>
    /// <returns>The level, or <see langword="null"/>.</returns>
    public static AlertSeverity? LevelOf(ChannelRoute route, IncidentMember member)
    {
        ArgumentNullException.ThrowIfNull(member);

        if (!Hears(route, member.Alert))
        {
            return null;
        }

        if (member.Worst >= AlertSeverity.Critical && route.SendCritical)
        {
            return AlertSeverity.Critical;
        }

        var warning = member.Alert.Severity == AlertSeverity.Warning || member.Worst == AlertSeverity.Warning;

        return warning && route.SendWarning ? AlertSeverity.Warning : null;
    }

    /// <summary>The incident as a channel hears it.</summary>
    /// <param name="route">The channel.</param>
    /// <param name="members">The incident's alerts, in the order they joined.</param>
    /// <returns>The alerts that count and the level, or <see langword="null"/> when none counts.</returns>
    public static HeardIncident? For(ChannelRoute route, IEnumerable<IncidentMember> members)
    {
        ArgumentNullException.ThrowIfNull(members);

        var counted = new List<AlertState>();
        var level = AlertSeverity.Advice;

        foreach (var member in members)
        {
            if (LevelOf(route, member) is { } at)
            {
                counted.Add(member.Alert);
                level = at > level ? at : level;
            }
        }

        return counted.Count == 0 ? null : new HeardIncident(counted, level);
    }

    /// <summary>
    /// An incident as a message to one channel tells it, at send time: only the alerts that count for the channel, the
    /// level they make, and a title from them, so a team never reads of another team's blocks. For webhook and email
    /// alike.
    /// </summary>
    /// <remarks>
    /// When none counts at a level the channel takes, as after the channel stopped taking Warnings, the alerts it hears
    /// at any level are named instead: an acknowledgement or a resolution of what it was told still reaches it.
    /// </remarks>
    /// <param name="route">The channel, with its audience as it is now.</param>
    /// <param name="incident">The incident as it is now, with every alert.</param>
    /// <returns>The incident as the channel hears it, or <see langword="null"/> when nothing in it is for it.</returns>
    public static IncidentSnapshot? Narrow(ChannelRoute route, IncidentSnapshot incident)
    {
        ArgumentNullException.ThrowIfNull(route);
        ArgumentNullException.ThrowIfNull(incident);

        var members = incident.Members;
        var counted = members.Where(member => LevelOf(route, member) is not null).ToList();
        AlertSeverity level;

        if (counted.Count > 0)
        {
            level = counted.Max(member => LevelOf(route, member)!.Value);
        }
        else
        {
            counted = [.. members.Where(member => Hears(route, member.Alert))];

            if (counted.Count == 0)
            {
                return null;
            }

            var worst = counted.Max(member => member.Worst);
            level = worst > AlertSeverity.Warning ? worst : AlertSeverity.Warning;
        }

        var current = incident.Incident with { Severity = level };

        if (counted.Count == members.Count)
        {
            return incident with { Incident = current };
        }

        // The title is the headline of the first alert that reached the worst level; the subject, which keeps the
        // channel's thread, is the headline of the first alert it heard of.
        var headline = counted.First(member => member.Worst == counted.Max(other => other.Worst));
        var first = counted[0].Alert;

        return incident with
        {
            Incident = current with
            {
                Title = NotificationMessages.Headline(headline.Alert),
                FirstTitle = first.Id == members[0].Alert.Id
                    ? current.FirstTitle
                    : NotificationMessages.Headline(first),
            },
            Alerts = [.. counted.Select(member => member.Alert)],
        };
    }

}
