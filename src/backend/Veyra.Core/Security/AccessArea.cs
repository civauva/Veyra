namespace Veyra.Core.Security;

/// <summary>
/// The parts of Veyra a team may open (ADR 0047). Every endpoint belongs to one; the menu shows only those a person
/// may open.
/// </summary>
public enum AccessArea
{
    /// <summary>The Overview and the home dashboards.</summary>
    Overview,

    /// <summary>The Log Explorer.</summary>
    Logs,

    /// <summary>Traces, with their N+1 findings.</summary>
    Traces,

    /// <summary>Metrics, with the Services and Hosts screens.</summary>
    Metrics,

    /// <summary>Database servers and their statements.</summary>
    Databases,

    /// <summary>Jobs and their runs.</summary>
    Jobs,

    /// <summary>Uptime checks: what Veyra checks itself, and the Windows services it watches (ADR 0049).</summary>
    Uptime,

    /// <summary>Alerts and incidents.</summary>
    Alerts,

    /// <summary>Issues: errors grouped as they arrive.</summary>
    Issues,

    /// <summary>
    /// The dependency map: what telemetry shows calling what, observed only, with the catalog's systems on Settings
    /// (ADR 0078). Its name stays <c>topology</c> so teams and links keep it.
    /// </summary>
    Topology,

    /// <summary>Topology maps: the maps people design, linked to the dependency map's blocks (ADR 0078).</summary>
    TopologyMaps,

    /// <summary>The data flow into Veyra.</summary>
    DataFlow,

    /// <summary>Integrations: what the agents read from each server.</summary>
    Integrations,

    /// <summary>Settings, with ingestion keys, notification channels, agents, servers, apps, and code sources.</summary>
    Settings,

    /// <summary>People and their access.</summary>
    Users,

    /// <summary>The audit trail.</summary>
    AuditTrail,
}
