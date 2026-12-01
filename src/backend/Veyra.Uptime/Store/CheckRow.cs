using Veyra.Core.Uptime;
using Veyra.Uptime.Checks;

namespace Veyra.Uptime.Store;

/// <summary>A check as stored: its settings, where it stands, and who made and last changed it.</summary>
/// <param name="Id">The check's ID.</param>
/// <param name="Settings">What it checks and how.</param>
/// <param name="State">Whether its target answers.</param>
/// <param name="Since">Since when it has been in that state; <see langword="null"/> while waiting.</param>
/// <param name="Failures">Failures in a row since its last success.</param>
/// <param name="LastRunAt">When it last ran, or when its service last sent an event.</param>
/// <param name="LastMs">How long its target took to answer last time, in milliseconds.</param>
/// <param name="LastDetail">What its last run found wrong, or what its service last did.</param>
/// <param name="CertificateExpiresAt">When its HTTPS server's certificate expires, when one was read.</param>
/// <param name="CreatedAt">When it was added.</param>
/// <param name="CreatedBy">Who added it.</param>
/// <param name="UpdatedAt">When it was last changed.</param>
/// <param name="UpdatedBy">Who last changed it.</param>
internal sealed record CheckRow(
    Guid Id,
    CheckSettings Settings,
    UptimeState State,
    DateTimeOffset? Since,
    int Failures,
    DateTimeOffset? LastRunAt,
    int? LastMs,
    string? LastDetail,
    DateTimeOffset? CertificateExpiresAt,
    DateTimeOffset CreatedAt,
    string CreatedBy,
    DateTimeOffset UpdatedAt,
    string UpdatedBy)
{
    /// <summary>Where the check stands, for <see cref="CheckProgress"/>.</summary>
    public CheckStanding Standing => new(State, Since, Failures);
}
