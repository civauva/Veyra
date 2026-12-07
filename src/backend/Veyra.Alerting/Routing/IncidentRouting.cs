using Veyra.Alerting.Notifications;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Routing;

/// <summary>
/// Reads ADR 0064's table per channel (ADR 0065): which channels are told what about a change, and when. Pure: it
/// decides from the routes kept in memory, and the queueing SQL gets the channels and their due times.
/// </summary>
/// <remarks>
/// A message about a Critical, and a reminder, goes after the channel's wait whatever its quiet hours; a message about
/// a Warning waits until they end. Acknowledged and resolved messages go at once, or in the morning for an incident
/// that is a Warning for the channel.
/// </remarks>
internal static class IncidentRouting
{
    /// <summary>What the per incident channels hear when an alert joins an incident, new or open.</summary>
    /// <param name="routes">The channels.</param>
    /// <param name="joining">The alert that joins, at the level it joins at.</param>
    /// <param name="others">The incident's other alerts.</param>
    /// <param name="at">When it joined; the waits count from here.</param>
    /// <returns>The channels it opens for, and those for which it becomes Critical.</returns>
    public static IncidentDues Joined(
        IEnumerable<ChannelRoute> routes,
        IncidentMember joining,
        IReadOnlyList<IncidentMember> others,
        DateTimeOffset at)
    {
        ArgumentNullException.ThrowIfNull(routes);
        ArgumentNullException.ThrowIfNull(joining);

        var opened = new List<ChannelDue>();
        var critical = new List<ChannelDue>();

        foreach (var route in routes.Where(route => route.Send == ChannelSendMode.Incident))
        {
            if (ChannelHearing.LevelOf(route, joining) is not { } level)
            {
                continue;
            }

            var before = ChannelHearing.For(route, others)?.Level;

            if (before is null)
            {
                opened.Add(new ChannelDue(route.ChannelId, Due(route, at, level)));
            }
            else if (level == AlertSeverity.Critical && before < AlertSeverity.Critical)
            {
                critical.Add(new ChannelDue(route.ChannelId, at + route.WaitCritical));
            }
        }

        return new IncidentDues(opened, critical);
    }

    /// <summary>What the per incident channels hear when an alert of an incident becomes Critical.</summary>
    /// <param name="routes">The channels.</param>
    /// <param name="before">The alert as it was, with the worst level it had reached then.</param>
    /// <param name="after">The alert as it is now.</param>
    /// <param name="others">The incident's other alerts.</param>
    /// <param name="at">When it rose; the waits count from here.</param>
    /// <returns>
    /// The channels that take only Critical, for which it opens now, and those that heard of it, for which it becomes
    /// Critical.
    /// </returns>
    public static IncidentDues Raised(
        IEnumerable<ChannelRoute> routes,
        IncidentMember before,
        AlertState after,
        IReadOnlyList<IncidentMember> others,
        DateTimeOffset at)
    {
        ArgumentNullException.ThrowIfNull(routes);
        ArgumentNullException.ThrowIfNull(before);
        ArgumentNullException.ThrowIfNull(after);
        ArgumentNullException.ThrowIfNull(others);

        var opened = new List<ChannelDue>();
        var critical = new List<ChannelDue>();
        var now = new IncidentMember(after, AlertSeverity.Critical);
        var earlier = others.Append(before).ToList();

        foreach (var route in routes.Where(route => route.Send == ChannelSendMode.Incident))
        {
            if (ChannelHearing.LevelOf(route, now) != AlertSeverity.Critical)
            {
                continue;
            }

            switch (ChannelHearing.For(route, earlier)?.Level)
            {
                case null:
                    opened.Add(new ChannelDue(route.ChannelId, at + route.WaitCritical));
                    break;
                case < AlertSeverity.Critical:
                    critical.Add(new ChannelDue(route.ChannelId, at + route.WaitCritical));
                    break;
            }
        }

        return new IncidentDues(opened, critical);
    }

    /// <summary>
    /// When each per incident channel the incident counts for may hear that it was acknowledged or resolved. The
    /// queueing SQL keeps only the channels a message about it went to.
    /// </summary>
    /// <param name="routes">The channels.</param>
    /// <param name="members">The incident's alerts.</param>
    /// <param name="at">When it was acknowledged or resolved.</param>
    /// <returns>The channels and when; at once for an incident that is Critical for the channel.</returns>
    public static IReadOnlyList<ChannelDue> Told(
        IEnumerable<ChannelRoute> routes,
        IReadOnlyList<IncidentMember> members,
        DateTimeOffset at)
    {
        ArgumentNullException.ThrowIfNull(routes);

        var dues = new List<ChannelDue>();

        foreach (var route in routes.Where(route => route.Send == ChannelSendMode.Incident))
        {
            if (ChannelHearing.For(route, members) is { } heard)
            {
                dues.Add(new ChannelDue(route.ChannelId, QuietTime.MayGoAt(at, heard.Level, route.Quiet, route.Zone)));
            }
        }

        return dues;
    }

    /// <summary>The per incident channels for which the incident is Critical, the only ones reminded of it.</summary>
    /// <param name="routes">The channels.</param>
    /// <param name="members">The incident's alerts.</param>
    /// <returns>The channels' IDs.</returns>
    public static IReadOnlyList<Guid> CriticalFor(
        IEnumerable<ChannelRoute> routes,
        IReadOnlyList<IncidentMember> members)
    {
        ArgumentNullException.ThrowIfNull(routes);

        return
        [
            .. routes
                .Where(route => route.Send == ChannelSendMode.Incident)
                .Where(route => ChannelHearing.For(route, members)?.Level == AlertSeverity.Critical)
                .Select(route => route.ChannelId),
        ];
    }

    /// <summary>
    /// The alerts of an incident that count for each per incident channel. The outbox reads from them whether an alert
    /// message told a channel of the incident before it was told per incident (ADR 0064).
    /// </summary>
    /// <param name="routes">The channels.</param>
    /// <param name="members">The incident's alerts.</param>
    /// <returns>Each channel with each alert that counts for it.</returns>
    public static IReadOnlyList<CountedAlert> Counted(
        IEnumerable<ChannelRoute> routes,
        IEnumerable<IncidentMember> members)
    {
        ArgumentNullException.ThrowIfNull(routes);
        ArgumentNullException.ThrowIfNull(members);

        var alerts = members.ToList();

        return
        [
            .. routes
                .Where(route => route.Send == ChannelSendMode.Incident)
                .SelectMany(route => alerts
                    .Where(member => ChannelHearing.LevelOf(route, member) is not null)
                    .Select(member => new CountedAlert(route.ChannelId, member.Alert.Id))),
        ];
    }

    /// <summary>
    /// Which channels told of every alert hear that an alert opened at, or rose to, a level, and when.
    /// </summary>
    /// <param name="routes">The channels.</param>
    /// <param name="alert">The alert.</param>
    /// <param name="level">The level it opened at or rose to.</param>
    /// <param name="at">When; the waits count from here.</param>
    /// <returns>The channels and when.</returns>
    public static IReadOnlyList<ChannelDue> AlertMessage(
        IEnumerable<ChannelRoute> routes,
        AlertState alert,
        AlertSeverity level,
        DateTimeOffset at)
    {
        ArgumentNullException.ThrowIfNull(routes);

        return
        [
            .. routes
                .Where(route => route.Send == ChannelSendMode.Alert && ChannelHearing.Counts(route, alert, level))
                .Select(route => new ChannelDue(route.ChannelId, Due(route, at, level))),
        ];
    }

    /// <summary>
    /// When each channel whose audience hears of an alert may hear that it resolved. The queueing SQL keeps only the
    /// channels that were told of it.
    /// </summary>
    /// <param name="routes">The channels.</param>
    /// <param name="alert">The alert, with the worst level it reached.</param>
    /// <param name="at">When it resolved.</param>
    /// <returns>The channels and when: at once for an alert that was Critical.</returns>
    public static IReadOnlyList<ChannelDue> AlertEnded(
        IEnumerable<ChannelRoute> routes,
        IncidentMember alert,
        DateTimeOffset at)
    {
        ArgumentNullException.ThrowIfNull(routes);
        ArgumentNullException.ThrowIfNull(alert);

        var level = alert.Worst >= AlertSeverity.Critical ? AlertSeverity.Critical : AlertSeverity.Warning;

        return
        [
            .. routes
                .Where(route => ChannelHearing.Hears(route, alert.Alert))
                .Select(route => new ChannelDue(
                    route.ChannelId,
                    QuietTime.MayGoAt(at, level, route.Quiet, route.Zone))),
        ];
    }

    // After the wait of the level, and for a Warning after the quiet hours.
    private static DateTimeOffset Due(ChannelRoute route, DateTimeOffset at, AlertSeverity level) =>
        QuietTime.MayGoAt(
            at + (level >= AlertSeverity.Critical ? route.WaitCritical : route.WaitWarning),
            level,
            route.Quiet,
            route.Zone);
}
