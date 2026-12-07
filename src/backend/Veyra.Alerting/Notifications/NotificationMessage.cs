using System.Text.Json.Serialization;

namespace Veyra.Alerting.Notifications;

/// <summary>
/// What Veyra tells a channel. Webhooks receive it as JSON; email turns it into a subject and a body.
/// </summary>
/// <param name="Event">What happened: <c>opened</c>, <c>escalated</c>, <c>resolved</c>, or <c>test</c>.</param>
/// <param name="Text">One readable line. Chat tools that take a <c>text</c> field show it as it is.</param>
/// <param name="Alert">The alert it is about; <see langword="null"/> for a test message.</param>
/// <param name="Incident">
/// The incident the alert belongs to (ADR 0026); <see langword="null"/> for a test message or an alert in none.
/// </param>
internal sealed record NotificationMessage(
    string Event,
    string Text,
    AlertNotice? Alert,
    IncidentNotice? Incident = null)
{
    /// <summary>The version of the webhook document a receiver reads now.</summary>
    public const int CurrentVersion = 2;

    /// <summary>
    /// The version of the document, so receivers can tell its shapes apart. Version 2 (ADR 0061) words the alert's
    /// level as <c>warning</c> or <c>critical</c>; the first carried no version and used the two levels of ADR 0012.
    /// </summary>
    [JsonPropertyOrder(-1)]
    public int Version { get; init; } = CurrentVersion;
}
