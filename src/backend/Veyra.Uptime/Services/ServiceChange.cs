namespace Veyra.Uptime.Services;

/// <summary>What a Service Control Manager event says a Windows service did (ADR 0049).</summary>
internal enum ServiceChange
{
    /// <summary>It entered the running state (7036).</summary>
    Running,

    /// <summary>It entered the stopped state (7036).</summary>
    Stopped,

    /// <summary>It ended unexpectedly (7031 or 7034).</summary>
    Crashed,
}
