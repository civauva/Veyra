using System.Globalization;
using Veyra.Core.Alerts;
using Veyra.Core.Uptime;
using Veyra.Query.Home;
using Veyra.Query.Overview.Headline.Api;

namespace Veyra.Query.Overview.Headline;

/// <summary>
/// What is coming (ADR 0081): disks that will be full and certificates that will expire, nearest first, leaving out
/// what an open alert already says. Pure.
/// </summary>
internal static class HeadlineComing
{
    /// <summary>How far ahead a filling disk is worth a line.</summary>
    public const double DiskDays = 14;

    /// <summary>How far ahead an expiring certificate is worth a line.</summary>
    public const double CertificateDays = 21;

    // The Alerting module's rules about a disk filling and a certificate expiring (ADR 0012, ADR 0049), by their ids,
    // since Query does not reference Alerting.
    private static readonly HashSet<string> _diskRules = new(["disk-space", "disk-filling"], StringComparer.Ordinal);

    private const string _certificateRule = "certificate-expiry";

    /// <summary>The lines, nearest first.</summary>
    /// <param name="disks">The disks with their forecast, as the home reads them.</param>
    /// <param name="checks">The checks the person sees.</param>
    /// <param name="open">The open alerts the person sees, so what is already a problem is not said twice.</param>
    /// <param name="now">Now.</param>
    /// <param name="most">The most lines: two in Simple, six in Advanced.</param>
    /// <returns>The lines.</returns>
    public static IReadOnlyList<HeadlineComingResponse> Of(
        IReadOnlyList<HomeDiskResponse> disks,
        IReadOnlyList<CheckHealth> checks,
        IReadOnlyList<AlertState> open,
        DateTimeOffset now,
        int most)
    {
        ArgumentNullException.ThrowIfNull(disks);
        ArgumentNullException.ThrowIfNull(checks);
        ArgumentNullException.ThrowIfNull(open);

        // Only an alert about the same disk or the same certificate already says it: another alert on the host or
        // the check, such as a full root disk or a check that is down, says nothing about this one.
        var alertedDisks = open
            .Where(alert => alert.ResolvedAt is null
                && alert.Subject.Kind == AlertBlockKind.Host
                && _diskRules.Contains(alert.Rule))
            .Select(alert => (alert.Subject.Name, alert.Subject.Part))
            .ToHashSet();
        var alertedCertificates = open
            .Where(alert => alert.ResolvedAt is null
                && alert.Subject.Kind == AlertBlockKind.Check
                && alert.Rule == _certificateRule)
            .Select(alert => alert.Subject.Name)
            .ToHashSet(StringComparer.Ordinal);

        var filling = disks
            .Where(disk => disk.DaysUntilFull is <= DiskDays
                && !alertedDisks.Contains((disk.Host, disk.Mountpoint)))
            .Select(disk => new HeadlineComingResponse(
                "disk",
                "host",
                disk.Host,
                null,
                null,
                $"Disk {disk.Mountpoint} on {disk.Host}",
                Within(disk.DaysUntilFull!.Value, "full", " at this pace"),
                disk.DaysUntilFull.Value));

        var expiring = checks
            .Where(check => check.CertificateExpiresAt is { } at
                && at > now
                && (at - now).TotalDays <= CertificateDays
                && !alertedCertificates.Contains(check.Name))
            .Select(check =>
            {
                var days = (check.CertificateExpiresAt!.Value - now).TotalDays;

                return new HeadlineComingResponse(
                    "certificate",
                    "check",
                    check.Name,
                    check.Environment,
                    check.Id,
                    $"Certificate of {check.Name}",
                    Within(days, "expires", ""),
                    days);
            });

        return [.. filling.Concat(expiring).OrderBy(item => item.Days).ThenBy(item => item.Name, StringComparer.Ordinal).Take(most)];
    }

    // "full in about 6 days at this pace", "expires in 9 days", "full within a day at this pace".
    private static string Within(double days, string what, string tail)
    {
        if (days < 1)
        {
            return $"{what} within a day{tail}";
        }

        var whole = (int)Math.Round(days);
        var about = what == "full" ? "about " : "";

        return string.Create(
            CultureInfo.InvariantCulture,
            $"{what} in {about}{whole} {(whole == 1 ? "day" : "days")}{tail}");
    }
}
