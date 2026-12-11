namespace Veyra.Core.Security;

/// <summary>
/// The policy names endpoints put on <c>[Authorize]</c>, one per area and level (ADR 0047). Attributes need constant
/// names; <see cref="AccessAreas.Policy"/> builds the same ones, and a test keeps the two equal.
/// </summary>
public static class AreaPolicies
{
    /// <summary>Opens the Overview.</summary>
    public const string OverviewView = "veyra.area.overview.view";

    /// <summary>Changes the Overview.</summary>
    public const string OverviewEdit = "veyra.area.overview.edit";

    /// <summary>Opens the Log Explorer.</summary>
    public const string LogsView = "veyra.area.logs.view";

    /// <summary>Changes in the Log Explorer.</summary>
    public const string LogsEdit = "veyra.area.logs.edit";

    /// <summary>Opens traces.</summary>
    public const string TracesView = "veyra.area.traces.view";

    /// <summary>Changes in traces.</summary>
    public const string TracesEdit = "veyra.area.traces.edit";

    /// <summary>Opens metrics, services, and hosts.</summary>
    public const string MetricsView = "veyra.area.metrics.view";

    /// <summary>Changes in metrics.</summary>
    public const string MetricsEdit = "veyra.area.metrics.edit";

    /// <summary>Opens the database servers.</summary>
    public const string DatabasesView = "veyra.area.databases.view";

    /// <summary>Changes on the database servers' screens.</summary>
    public const string DatabasesEdit = "veyra.area.databases.edit";

    /// <summary>Opens jobs.</summary>
    public const string JobsView = "veyra.area.jobs.view";

    /// <summary>Changes in jobs.</summary>
    public const string JobsEdit = "veyra.area.jobs.edit";

    /// <summary>Opens the uptime checks.</summary>
    public const string UptimeView = "veyra.area.uptime.view";

    /// <summary>Adds, changes, pauses, and deletes uptime checks.</summary>
    public const string UptimeEdit = "veyra.area.uptime.edit";

    /// <summary>Opens alerts and incidents.</summary>
    public const string AlertsView = "veyra.area.alerts.view";

    /// <summary>Acknowledges and ignores alerts and incidents.</summary>
    public const string AlertsEdit = "veyra.area.alerts.edit";

    /// <summary>Opens issues.</summary>
    public const string IssuesView = "veyra.area.issues.view";

    /// <summary>Resolves, ignores, and reopens issues.</summary>
    public const string IssuesEdit = "veyra.area.issues.edit";

    /// <summary>Opens the dependency map.</summary>
    public const string TopologyView = "veyra.area.topology.view";

    /// <summary>Changes the dependency map's catalog: Admins only, since teams open it to View at most.</summary>
    public const string TopologyEdit = "veyra.area.topology.edit";

    /// <summary>Opens the topology maps.</summary>
    public const string TopologyMapsView = "veyra.area.topology-maps.view";

    /// <summary>Makes, changes, and deletes topology maps.</summary>
    public const string TopologyMapsEdit = "veyra.area.topology-maps.edit";

    /// <summary>Opens the data flow.</summary>
    public const string DataFlowView = "veyra.area.data-flow.view";

    /// <summary>Changes in the data flow.</summary>
    public const string DataFlowEdit = "veyra.area.data-flow.edit";

    /// <summary>Opens integrations.</summary>
    public const string IntegrationsView = "veyra.area.integrations.view";

    /// <summary>Changes integrations.</summary>
    public const string IntegrationsEdit = "veyra.area.integrations.edit";

    /// <summary>Opens settings.</summary>
    public const string SettingsView = "veyra.area.settings.view";

    /// <summary>Changes settings.</summary>
    public const string SettingsEdit = "veyra.area.settings.edit";

    /// <summary>Opens people.</summary>
    public const string UsersView = "veyra.area.users.view";

    /// <summary>Changes people.</summary>
    public const string UsersEdit = "veyra.area.users.edit";

    /// <summary>Opens the audit trail.</summary>
    public const string AuditTrailView = "veyra.area.audit-trail.view";

    /// <summary>Changes in the audit trail.</summary>
    public const string AuditTrailEdit = "veyra.area.audit-trail.edit";

    /// <summary>
    /// The Simple view's limit: refuses the Advanced-only parts to a person whose teams all keep them to Simple.
    /// </summary>
    public const string AdvancedView = "veyra.advanced";
}
