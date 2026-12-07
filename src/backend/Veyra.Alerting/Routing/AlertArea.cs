namespace Veyra.Alerting.Routing;

/// <summary>
/// The area an alert belongs to (ADR 0065), so a channel can take only some areas, such as a DBA channel that hears
/// databases only. The names are what the API and <c>alerting.channel.areas</c> keep.
/// </summary>
public enum AlertArea
{
    /// <summary>Alerts on services, except jobs'.</summary>
    Services,

    /// <summary>Alerts on database servers, except SQL Agent jobs'.</summary>
    Databases,

    /// <summary>Alerts on hosts and their disks.</summary>
    Hosts,

    /// <summary>Alerts on containers.</summary>
    Containers,

    /// <summary>Uptime checks and their certificates.</summary>
    Uptime,

    /// <summary>Traced jobs that failed, and SQL Server Agent jobs.</summary>
    Jobs,

    /// <summary>Veyra's own: an agent that lost telemetry.</summary>
    Veyra,
}
