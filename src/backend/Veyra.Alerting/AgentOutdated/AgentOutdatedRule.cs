using Veyra.Core.Alerts;

namespace Veyra.Alerting.AgentOutdated;

/// <summary>
/// Decides whether an agent needs updating (VEY-127). Pure logic, tested without a database.
/// </summary>
internal static class AgentOutdatedRule
{
    /// <summary>
    /// The window the rule names. It judges the agent's version as it stands, not a measurement over time, so this is
    /// only how often it is looked at again.
    /// </summary>
    public static readonly TimeSpan Window = TimeSpan.FromMinutes(10);

    /// <summary>Returns the level the agent's alert should have now.</summary>
    /// <param name="releasesBehind">How many releases the agent is behind; <see langword="null"/> when unknown.</param>
    /// <returns>
    /// Advice while it is behind: an older agent keeps reading, but without what later releases fixed or added, so it
    /// is better updated and never worth a message (ADR 0061); <see langword="null"/> otherwise.
    /// </returns>
    public static AlertSeverity? Evaluate(int? releasesBehind) =>
        releasesBehind > 0 ? AlertSeverity.Advice : null;
}
