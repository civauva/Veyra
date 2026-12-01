namespace Veyra.Core.Uptime;

/// <summary>
/// A Service Control Manager event as an agent sends it (ADR 0049): one log record whose <c>veyra_record</c> attribute
/// is <see cref="Kind"/>, sent from the agent's services pipeline.
/// </summary>
/// <param name="Environment">The environment the agent's host belongs to, if it named one.</param>
/// <param name="HostName">The host the event happened on.</param>
/// <param name="Attributes">
/// The record's attributes: the event's ID, and the parts of its data that name the service and its state.
/// </param>
/// <param name="At">When Windows wrote the event.</param>
public sealed record ServiceEventReport(
    string? Environment,
    string? HostName,
    IReadOnlyDictionary<string, string> Attributes,
    DateTimeOffset At)
{
    /// <summary>The <c>veyra_record</c> value of a service event.</summary>
    public const string Kind = "windows.service";
}
