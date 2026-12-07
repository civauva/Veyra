using System.Text.Json.Serialization;

namespace Veyra.Alerting.Notifications;

/// <summary>
/// What Veyra tells a channel set to one message per incident (ADR 0064). Webhooks receive it as JSON; email turns it
/// into a message of the incident's thread.
/// </summary>
/// <param name="Event">
/// What happened: <c>incident.opened</c>, <c>incident.worsened</c>, <c>incident.reminder</c>,
/// <c>incident.acknowledged</c>, or <c>incident.resolved</c>.
/// </param>
/// <param name="Text">One readable line. Chat tools that take a <c>text</c> field show it as it is.</param>
/// <param name="Incident">The incident as it is now.</param>
/// <param name="Alerts">
/// Its open alerts, each shaped as the alert object of an alert document; every alert it had once none is open.
/// </param>
/// <param name="Email">The subject, thread, and opening line when the channel is email. Never part of the JSON.</param>
internal sealed record IncidentMessage(
    string Event,
    string Text,
    IncidentDocument Incident,
    IReadOnlyList<AlertNotice> Alerts,
    [property: JsonIgnore] IncidentEmail Email)
{
    /// <summary>The version of the document; the same as alert documents, which it sits beside.</summary>
    [JsonPropertyOrder(-1)]
    public int Version { get; init; } = NotificationMessage.CurrentVersion;
}
