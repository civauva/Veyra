namespace Veyra.Alerting.Api;

/// <summary>Everything the Notifications screen shows: the email server and every channel.</summary>
/// <param name="EmailServer">The SMTP server from Veyra's settings, without its password.</param>
/// <param name="Channels">The channels, by name.</param>
/// <param name="PersonalChannels">
/// How many people have their own notifications switched on (ADR 0065). Their channels are theirs, so they are counted,
/// not listed.
/// </param>
public sealed record NotificationChannelsResponse(
    EmailServerResponse EmailServer,
    IReadOnlyList<ChannelResponse> Channels,
    int PersonalChannels);
