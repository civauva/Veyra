namespace Veyra.Alerting.Api;

/// <summary>Who a shared channel is for (ADR 0065).</summary>
/// <param name="Team">
/// The team whose things it hears; <see langword="null"/> for everyone. A team that was deleted is still named here,
/// and its channel hears nothing until an Admin chooses again.
/// </param>
public sealed record ChannelAudienceResponse(Guid? Team);
