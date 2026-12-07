namespace Veyra.Alerting.Notifications;

/// <summary>Who a shared channel is for, as an administrator enters it (ADR 0065).</summary>
/// <param name="Team">
/// The team whose things it hears, and whose view its messages name; <see langword="null"/> for everyone.
/// </param>
public sealed record ChannelAudienceInput(Guid? Team);
