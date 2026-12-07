namespace Veyra.Alerting.Uptime;

/// <summary>
/// The rule for an HTTPS check's certificate that expires soon (ADR 0049), bound from
/// <c>Veyra:Alerting:CertificateExpiry</c>.
/// </summary>
public sealed class CertificateExpiryOptions
{
    /// <summary>Whether the rule runs.</summary>
    public bool Enabled { get; set; } = true;

    /// <summary>Days before the certificate expires that raise advice: time enough to plan its renewal.</summary>
    public int AdviceDays { get; set; } = 30;

    /// <summary>Days before the certificate expires that raise a warning.</summary>
    public int WarningDays { get; set; } = 14;

    /// <summary>
    /// Days before it expires that raise a critical alert; an expired certificate is critical too.
    /// </summary>
    public int CriticalDays { get; set; } = 3;
}
