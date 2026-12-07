using Veyra.Alerting.Notifications;
using Veyra.Core.Security;

namespace Veyra.Alerting.Routing;

/// <summary>
/// What one channel hears and when (ADR 0065), from the channel and its audience as they are now: kept in memory, so
/// deciding who hears an incident is a check of each route, not a query.
/// </summary>
/// <param name="ChannelId">The channel.</param>
/// <param name="Send">One message per incident, or every alert (ADR 0064).</param>
/// <param name="SendCritical">Whether it takes Critical.</param>
/// <param name="SendWarning">Whether it takes Warning.</param>
/// <param name="SendResolved">Whether it hears that what it was told of resolved.</param>
/// <param name="Areas">The areas it takes; <see langword="null"/> or empty for every area.</param>
/// <param name="Scope">
/// The blocks its audience sees: everything for everyone, a team's scope, or a person's; <see langword="null"/> when
/// the audience hears nothing, as a gone team, a team that may not view Alerts, or a person whose account is off.
/// </param>
/// <param name="Follows">
/// For a person who hears only what they follow, the blocks they follow; <see langword="null"/> for every block of the
/// scope.
/// </param>
/// <param name="WaitCritical">How long a message about a Critical waits.</param>
/// <param name="WaitWarning">How long a message about a Warning waits.</param>
/// <param name="RemindHours">How often a Critical incident nobody acknowledged is sent again; 0 for never.</param>
/// <param name="Quiet">Its quiet hours, or <see langword="null"/> for none.</param>
/// <param name="Zone">The zone its quiet hours are read in.</param>
internal sealed record ChannelRoute(
    Guid ChannelId,
    ChannelSendMode Send,
    bool SendCritical,
    bool SendWarning,
    bool SendResolved,
    IReadOnlySet<AlertArea>? Areas,
    ReadScope? Scope,
    IReadOnlySet<FollowedBlock>? Follows,
    TimeSpan WaitCritical,
    TimeSpan WaitWarning,
    int RemindHours,
    QuietHours? Quiet,
    TimeZoneInfo Zone)
{
    /// <summary>The route of a channel for its audience.</summary>
    /// <param name="channel">The channel.</param>
    /// <param name="audience">Who it is for, as they are now.</param>
    /// <returns>The route.</returns>
    public static ChannelRoute For(NotificationChannel channel, ChannelAudience audience)
    {
        ArgumentNullException.ThrowIfNull(channel);
        ArgumentNullException.ThrowIfNull(audience);

        return new ChannelRoute(
            channel.Id,
            channel.Send,
            channel.SendCritical,
            channel.SendWarning,
            channel.SendResolved,
            channel.Areas is { Count: > 0 } areas ? areas.ToHashSet() : null,
            audience.Scope,
            channel.OnlyFollowed ? audience.Follows ?? new HashSet<FollowedBlock>() : null,
            TimeSpan.FromMinutes(channel.WaitCriticalMinutes),
            TimeSpan.FromMinutes(channel.WaitWarningMinutes),
            channel.RemindHours,
            channel.Quiet,
            audience.Zone);
    }
}
