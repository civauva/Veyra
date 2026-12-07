namespace Veyra.Alerting.Incidents;

/// <summary>How alerts are grouped into incidents (ADR 0026), bound from <c>Veyra:Alerting:Incidents</c>.</summary>
public sealed class IncidentOptions
{
    /// <summary>
    /// How close together related alerts must open to share an incident, in minutes. Defaults to 15: long enough for
    /// a failure to spread from a database to the services that use it, short enough that tomorrow's failure of the
    /// same block is an incident of its own.
    /// </summary>
    public int GroupingMinutes { get; set; } = 15;

    /// <summary>
    /// How long an incident whose alerts all ended stays quiet before it resolves, in minutes, from 0 to 60 (ADR 0064).
    /// Defaults to 5: a flapping disk that comes back within it is one incident and one email thread, not ten. 0
    /// resolves at once.
    /// </summary>
    public int QuietMinutes { get; set; } = 5;
}
