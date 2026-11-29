namespace Veyra.Alerting.AgentLoss;

/// <summary>
/// Settings of the built-in rule for a Veyra agent losing telemetry, bound from the <c>Veyra:Alerting:AgentLoss</c>
/// section (ADR 0032).
/// </summary>
/// <remarks>
/// The rule raises a warning on a host whose agent refused or dropped telemetry in the last ten minutes, and clears
/// when ten minutes pass without a loss.
/// </remarks>
public sealed class AgentLossOptions
{
    /// <summary>Whether the rule runs. On by default.</summary>
    public bool Enabled { get; set; } = true;
}
