namespace Veyra.Alerting.Routing;

/// <summary>What the per incident channels are told when an alert joins an incident or rises (ADR 0065).</summary>
/// <param name="Opened">
/// Channels the incident opens for now: the first alert that counts for them joined, which may be after the incident
/// opened for others.
/// </param>
/// <param name="Critical">
/// Channels that heard of it already, for which it becomes Critical now: their waiting opened message is due sooner,
/// or they hear that it worsened.
/// </param>
internal sealed record IncidentDues(IReadOnlyList<ChannelDue> Opened, IReadOnlyList<ChannelDue> Critical)
{
    /// <summary>Whether no channel is told anything.</summary>
    public bool IsEmpty => Opened.Count == 0 && Critical.Count == 0;
}
