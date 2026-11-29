namespace Veyra.Alerting.AgentLoss;

/// <summary>Why a Veyra agent lost telemetry, as its own log says (ADR 0032).</summary>
internal enum AgentLossCause
{
    /// <summary>The agent reached its memory limit and refused what it read.</summary>
    Memory,

    /// <summary>The agent could not send what it read to Veyra, and gave up on it.</summary>
    Sending,
}
