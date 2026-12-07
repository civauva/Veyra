namespace Veyra.Alerting.Routing;

/// <summary>A message to queue for one channel, and when it may go (ADR 0064, ADR 0065).</summary>
/// <param name="ChannelId">The channel.</param>
/// <param name="At">When it is due: after the channel's wait, and for a Warning after its quiet hours.</param>
internal sealed record ChannelDue(Guid ChannelId, DateTimeOffset At);
