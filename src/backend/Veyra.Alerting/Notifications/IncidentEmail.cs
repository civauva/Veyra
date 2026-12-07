namespace Veyra.Alerting.Notifications;

/// <summary>
/// What makes the messages of one incident to one email channel one thread (ADR 0064): the same subject, and headers
/// that point at the first message.
/// </summary>
/// <param name="Subject">The subject of the whole thread: <c>[Veyra] INC-42: {the incident's first title}</c>.</param>
/// <param name="Opening">What is new, the first line of the body: "Opened as Critical", "Acknowledged by Ana".</param>
/// <param name="AlertLines">
/// One line per alert of the message, in its order: "Critical: orders logs 6.2% errors", or how an ended one ended.
/// </param>
/// <param name="MessageId">This message's <c>Message-ID</c>, without angle brackets.</param>
/// <param name="ThreadId">
/// The <c>Message-ID</c> of the thread's opened message, which a later message names in <c>In-Reply-To</c> and
/// <c>References</c>; <see langword="null"/> for the opened message itself.
/// </param>
internal sealed record IncidentEmail(
    string Subject,
    string Opening,
    IReadOnlyList<string> AlertLines,
    string MessageId,
    string? ThreadId);
