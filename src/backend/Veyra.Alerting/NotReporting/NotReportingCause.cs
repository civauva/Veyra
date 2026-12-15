namespace Veyra.Alerting.NotReporting;

/// <summary>Why a database server or host stopped reporting, as far as Veyra can tell (VEY-249).</summary>
public enum NotReportingCause
{
    /// <summary>Its figures stopped, and nothing says why: a machine down, or a Collector of its own stopped.</summary>
    NoFigures,

    /// <summary>The Veyra agent runs but cannot reach the server: refused, timed out, or its name is unknown.</summary>
    Unreachable,

    /// <summary>The Veyra agent that reads it, or runs on the host, stopped connecting.</summary>
    AgentStopped,

    /// <summary>
    /// The server answers but refuses the agent: its login, its certificate, a grant, or the agent's settings. The
    /// server itself may be well.
    /// </summary>
    Refused,

    /// <summary>The agent that is to read it has never connected.</summary>
    NotSetUp,
}

/// <summary>The names the API gives the causes.</summary>
internal static class NotReportingCauses
{
    /// <summary>Names a cause as the API spells it, such as <c>agent-stopped</c>.</summary>
    /// <param name="cause">The cause.</param>
    /// <returns>The name.</returns>
    public static string Name(NotReportingCause cause) =>
        cause switch
        {
            NotReportingCause.Unreachable => "unreachable",
            NotReportingCause.AgentStopped => "agent-stopped",
            NotReportingCause.Refused => "refused",
            NotReportingCause.NotSetUp => "not-set-up",
            _ => "no-figures",
        };
}
