namespace Veyra.Alerting.Api;

/// <summary>The weekly digest as it would go out now, for the Settings screen's preview (ADR 0037).</summary>
/// <param name="From">The start of the week it covers: seven days ago.</param>
/// <param name="To">The end of the week: now.</param>
/// <param name="Subject">The email's subject, as it is sent.</param>
/// <param name="Body">The email's plain-text body.</param>
/// <param name="Channels">The names of the email channels that receive it; empty when none does.</param>
public sealed record DigestPreviewResponse(
    DateTimeOffset From,
    DateTimeOffset To,
    string Subject,
    string Body,
    IReadOnlyList<string> Channels);
