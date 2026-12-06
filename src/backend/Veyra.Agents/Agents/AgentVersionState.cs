namespace Veyra.Agents.Agents;

/// <summary>How an agent's version stands against the one this Veyra pins (VEY-127).</summary>
public enum AgentVersionState
{
    /// <summary>It runs the version Veyra expects.</summary>
    Current,

    /// <summary>It runs an older version, installed before a Veyra release raised the pin.</summary>
    Outdated,

    /// <summary>It runs a newer version, such as after Veyra was rolled back.</summary>
    Newer,
}
