namespace Veyra.Core.Uptime;

/// <summary>
/// An uptime check as the alert rules read it (ADR 0049): its block, its state, and its certificate's expiry.
/// </summary>
/// <param name="Id">The check's ID.</param>
/// <param name="Environment">The environment it belongs to.</param>
/// <param name="Name">Its name, unique within the environment; the alert's block name.</param>
/// <param name="Kind">
/// What it checks: <c>http</c>, <c>tcp</c>, <c>dns</c>, <c>ping</c>, or <c>windows-service</c>.
/// </param>
/// <param name="Target">What it checks, such as a URL or a host and port, for the alert's words.</param>
/// <param name="State">Whether its target answers.</param>
/// <param name="Since">Since when it has been in its state; <see langword="null"/> while waiting.</param>
/// <param name="Detail">
/// Why its last run failed, or what the service last did; <see langword="null"/> when nothing.
/// </param>
/// <param name="CertificateExpiresAt">
/// When the certificate of an HTTPS check's server expires; <see langword="null"/> for other checks, or before one
/// was read.
/// </param>
/// <param name="OnMap">Whether the check is a block of the topology map.</param>
/// <param name="Watches">
/// The service or host the check watches (VEY-150); the map draws a line to it. <see langword="null"/> for neither.
/// </param>
public sealed record CheckHealth(
    Guid Id,
    string Environment,
    string Name,
    string Kind,
    string Target,
    UptimeState State,
    DateTimeOffset? Since,
    string? Detail,
    DateTimeOffset? CertificateExpiresAt,
    bool OnMap = false,
    CheckWatches? Watches = null);
