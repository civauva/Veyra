namespace Veyra.Core.Agents;

/// <summary>
/// How far a Veyra agent gets with a database server it reads (VEY-249): whether its figures arrive, and if not, the
/// step that fails. The Agents module tells it; the not-reporting rule says it in its alert.
/// </summary>
public enum DatabaseServerReach
{
    /// <summary>Its figures arrive.</summary>
    Receiving,

    /// <summary>The agent reads it, but no figure has arrived yet.</summary>
    WaitingForData,

    /// <summary>The agent that reads it has never connected to Veyra.</summary>
    AgentNotConnected,

    /// <summary>The agent that reads it stopped connecting to Veyra.</summary>
    AgentOffline,

    /// <summary>The agent could not apply the settings Veyra sent it.</summary>
    ConfigurationFailed,

    /// <summary>The server refused the agent's login.</summary>
    LoginFailed,

    /// <summary>The agent cannot reach the server: refused, timed out, or its name is unknown.</summary>
    Unreachable,

    /// <summary>The agent refused the server's certificate.</summary>
    CertificateRejected,

    /// <summary>The agent logs in, but a grant it needs is missing.</summary>
    GrantMissing,

    /// <summary>The agent's reads fail for a reason Veyra does not know.</summary>
    Failing,
}
