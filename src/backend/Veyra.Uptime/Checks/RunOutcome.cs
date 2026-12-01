namespace Veyra.Uptime.Checks;

/// <summary>What one run of a check found, or what one event said a Windows service did.</summary>
/// <param name="Ok">Whether the target answered as expected.</param>
/// <param name="At">When the run started, or when Windows wrote the event.</param>
/// <param name="Ms">How long the target took to answer, in milliseconds; <see langword="null"/> when unknown.</param>
/// <param name="Detail">
/// What went wrong, or what the target answered; <see langword="null"/> when nothing to say.
/// </param>
/// <param name="CertificateExpiresAt">When an HTTPS server's certificate expires, when one was read.</param>
internal sealed record RunOutcome(
    bool Ok,
    DateTimeOffset At,
    int? Ms,
    string? Detail,
    DateTimeOffset? CertificateExpiresAt);
