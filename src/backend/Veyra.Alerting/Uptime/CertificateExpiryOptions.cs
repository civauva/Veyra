namespace Veyra.Alerting.Uptime;

/// <summary>
/// The rule for an HTTPS check's certificate that expires soon (ADR 0049), bound from
/// <c>Veyra:Alerting:CertificateExpiry</c>.
/// </summary>
public sealed class CertificateExpiryOptions
{
    /// <summary>Whether the rule runs.</summary>
    public bool Enabled { get; set; } = true;

    /// <summary>Days before the certificate expires that raise a caution.</summary>
    public int CautionDays { get; set; } = 14;

    /// <summary>Days before it expires that raise a warning; an expired certificate is a warning too.</summary>
    public int WarningDays { get; set; } = 3;
}
