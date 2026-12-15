namespace Veyra.Alerting.NotReporting;

/// <summary>
/// Settings of the built-in rule for a database server or host that stopped reporting, bound from the
/// <c>Veyra:Alerting:NotReporting</c> section (VEY-249).
/// </summary>
/// <remarks>
/// The rule raises a critical alert once a database server or host has sent no figure for five minutes, and a warning
/// when the server answers but refuses the agent. It clears once figures arrive again.
/// </remarks>
public sealed class NotReportingOptions
{
    /// <summary>Whether the rule runs. On by default.</summary>
    public bool Enabled { get; set; } = true;
}
