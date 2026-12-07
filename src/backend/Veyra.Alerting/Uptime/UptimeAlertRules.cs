using Veyra.Core.Alerts;
using Veyra.Core.Uptime;

namespace Veyra.Alerting.Uptime;

/// <summary>
/// The two rules over uptime checks (ADR 0049): a check that is down is critical; an HTTPS certificate that expires
/// within a month is advice, within two weeks a warning, and critical when it is close or past (ADR 0061).
/// </summary>
internal static class UptimeAlertRules
{
    /// <summary>The window an uptime alert says it measures over: one check, judged as it stands.</summary>
    public static readonly TimeSpan DownWindow = TimeSpan.FromMinutes(1);

    /// <summary>The window a certificate alert says it measures over.</summary>
    public static readonly TimeSpan CertificateWindow = TimeSpan.FromDays(1);

    /// <summary>The severity of a check's down alert.</summary>
    /// <param name="check">The check.</param>
    /// <returns>A critical alert while it is down; none otherwise, which resolves an open alert.</returns>
    public static AlertSeverity? Down(CheckHealth check)
    {
        ArgumentNullException.ThrowIfNull(check);

        return check.State == UptimeState.Down ? AlertSeverity.Critical : null;
    }

    /// <summary>How long a check has been down.</summary>
    /// <param name="check">The check.</param>
    /// <param name="now">The time.</param>
    /// <returns>The seconds since it went down; 0 when it is not down.</returns>
    public static double DownSeconds(CheckHealth check, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(check);

        return check.State == UptimeState.Down && check.Since is { } since
            ? Math.Max(0, Math.Round((now - since).TotalSeconds))
            : 0;
    }

    /// <summary>How many days are left before an HTTPS check's certificate expires.</summary>
    /// <param name="check">The check.</param>
    /// <param name="now">The time.</param>
    /// <returns>
    /// The days, below 0 once it expired; <see langword="null"/> for a check that is paused or has no certificate.
    /// </returns>
    public static double? DaysLeft(CheckHealth check, DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(check);

        return check.State != UptimeState.Paused && check.CertificateExpiresAt is { } expires
            ? Math.Round((expires - now).TotalDays, 1)
            : null;
    }

    /// <summary>The severity of a certificate alert.</summary>
    /// <param name="daysLeft">The days left, from <see cref="DaysLeft"/>.</param>
    /// <param name="options">The rule's levels.</param>
    /// <returns>
    /// Critical, a warning, or advice within their days; none beyond, which resolves an open alert.
    /// </returns>
    public static AlertSeverity? Certificate(double? daysLeft, CertificateExpiryOptions options)
    {
        ArgumentNullException.ThrowIfNull(options);

        return daysLeft switch
        {
            null => null,
            var days when days <= options.CriticalDays => AlertSeverity.Critical,
            var days when days <= options.WarningDays => AlertSeverity.Warning,
            var days when days <= options.AdviceDays => AlertSeverity.Advice,
            _ => null,
        };
    }
}
