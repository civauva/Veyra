namespace Veyra.Alerting.Uptime;

/// <summary>
/// The rule for an uptime check that is down (ADR 0049), bound from <c>Veyra:Alerting:UptimeDown</c>.
/// </summary>
public sealed class UptimeDownOptions
{
    /// <summary>Whether the rule runs.</summary>
    public bool Enabled { get; set; } = true;
}
