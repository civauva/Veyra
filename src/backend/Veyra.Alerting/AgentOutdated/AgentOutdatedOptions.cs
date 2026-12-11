namespace Veyra.Alerting.AgentOutdated;

/// <summary>
/// Settings of the built-in rule for a Veyra agent installed with an older Veyra, bound from the
/// <c>Veyra:Alerting:AgentOutdated</c> section (VEY-127).
/// </summary>
/// <remarks>
/// The rule gives advice on the host of an agent whose programs are a release or more behind the version this Veyra
/// installs and tests, and clears once the agent is updated.
/// </remarks>
public sealed class AgentOutdatedOptions
{
    /// <summary>Whether the rule runs. On by default.</summary>
    public bool Enabled { get; set; } = true;
}
