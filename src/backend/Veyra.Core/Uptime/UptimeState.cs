namespace Veyra.Core.Uptime;

/// <summary>Whether an uptime check's target answers (ADR 0049).</summary>
public enum UptimeState
{
    /// <summary>Not known yet: the check has not run, or a Windows service has sent no event yet.</summary>
    Waiting = 0,

    /// <summary>The target answered as expected.</summary>
    Up = 1,

    /// <summary>The target failed as many times in a row as the check allows, or the service stopped.</summary>
    Down = 2,

    /// <summary>The check is switched off; it keeps its history and is neither up nor down.</summary>
    Paused = 3,
}
