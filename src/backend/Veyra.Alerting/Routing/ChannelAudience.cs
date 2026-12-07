using Veyra.Core.Security;

namespace Veyra.Alerting.Routing;

/// <summary>
/// Who a channel is for, as they are now (ADR 0065): everyone, a team, or one person, read from Access through Core's
/// audiences.
/// </summary>
/// <param name="Scope">What the audience sees; <see langword="null"/> when it hears nothing.</param>
/// <param name="Silence">
/// Why it hears nothing, in the words a skipped message shows, such as "the account is off"; null when it hears.
/// </param>
/// <param name="Follows">For a person, the blocks they follow.</param>
/// <param name="Email">For a person, their account's address as it is now.</param>
/// <param name="Zone">The zone the channel's quiet hours are read in.</param>
internal sealed record ChannelAudience(
    ReadScope? Scope,
    string? Silence,
    IReadOnlySet<FollowedBlock>? Follows,
    string? Email,
    TimeZoneInfo Zone)
{
    /// <summary>Why a personal channel is sent nothing: its owner's account is switched off.</summary>
    public const string AccountOff = "the account is off";

    /// <summary>Why a personal channel is sent nothing: its owner's account is gone.</summary>
    public const string AccountGone = "the account is gone";

    /// <summary>Why a personal channel is sent nothing: its owner may not view Alerts.</summary>
    public const string AccountWithoutAlerts = "the account may not view alerts";

    /// <summary>Why a team channel is sent nothing: its team was deleted.</summary>
    public const string TeamGone = "the team is gone";

    /// <summary>Why a team channel is sent nothing: its team may not view Alerts.</summary>
    public const string TeamWithoutAlerts = "the team may not view alerts";

    /// <summary>A shared channel for everyone, which sees every block.</summary>
    /// <param name="zone">The zone of its quiet hours.</param>
    /// <returns>The audience.</returns>
    public static ChannelAudience Everyone(TimeZoneInfo zone) => new(ReadScope.Everything, null, null, null, zone);

    /// <summary>An audience that hears nothing.</summary>
    /// <param name="reason">Why, as a skipped message shows it.</param>
    /// <param name="zone">The zone of its quiet hours.</param>
    /// <returns>The audience.</returns>
    public static ChannelAudience Silent(string reason, TimeZoneInfo zone) => new(null, reason, null, null, zone);
}
