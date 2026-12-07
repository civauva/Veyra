using Veyra.Core.Alerts;

namespace Veyra.Alerting.AgentLoss;

/// <summary>
/// Decides whether a Veyra agent is losing telemetry, from the lines its own log writes when it does (ADR 0032). Pure
/// logic, tested without a database.
/// </summary>
/// <remarks>
/// The agent is the upstream OpenTelemetry Collector. Its memory limiter writes "Refusing data." when it turns away
/// what the agent read, and "above hard limit" when memory runs past the limit; its exporters write "Dropping data."
/// or "Rejecting data." when they give up sending. A retry, or a cleanup that brought memory back down, loses nothing,
/// so it is not one of them.
/// </remarks>
internal static class AgentLossRule
{
    /// <summary>The window the rule looks back over; the alert closes once a whole window passes without a loss.</summary>
    public static readonly TimeSpan Window = TimeSpan.FromMinutes(10);

    /// <summary>The phrases of the agent's lines that mean telemetry was lost, with why.</summary>
    public static readonly IReadOnlyList<(string Phrase, AgentLossCause Cause)> Signals =
    [
        ("Refusing data.", AgentLossCause.Memory),
        ("above hard limit", AgentLossCause.Memory),
        ("Dropping data.", AgentLossCause.Sending),
        ("Rejecting data.", AgentLossCause.Sending),
    ];

    /// <summary>Tells why a line of the agent's log lost telemetry, if it did.</summary>
    /// <param name="body">The line's message.</param>
    /// <returns>The cause; <see langword="null"/> for a line that lost nothing.</returns>
    public static AgentLossCause? CauseOf(string body)
    {
        ArgumentNullException.ThrowIfNull(body);

        foreach (var (phrase, cause) in Signals)
        {
            if (body.Contains(phrase, StringComparison.OrdinalIgnoreCase))
            {
                return cause;
            }
        }

        return null;
    }

    /// <summary>Returns the severity the host's alert should have now.</summary>
    /// <param name="losses">The agent's lines in the window that lost telemetry.</param>
    /// <returns>
    /// A warning while any telemetry was lost in the window: what is lost is gone for good, but Veyra and the
    /// systems it watches go on, so it needs care rather than someone woken (ADR 0061); <see langword="null"/> once a
    /// whole window passed without a loss.
    /// </returns>
    public static AlertSeverity? Evaluate(int losses) => losses > 0 ? AlertSeverity.Warning : null;
}
