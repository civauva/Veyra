namespace Veyra.Core.Settings;

/// <summary>What happened to a monitored system or agent.</summary>
public enum MonitoringChangeKind
{
    /// <summary>It was set up.</summary>
    Added,

    /// <summary>Some of its fields changed.</summary>
    Changed,

    /// <summary>It was removed.</summary>
    Removed,

    /// <summary>Everything it held was deleted, as all telemetry is by "Clear all telemetry" (VEY-59).</summary>
    Cleared,
}
