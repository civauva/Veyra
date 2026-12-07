using Veyra.Core.Alerts;

namespace Veyra.Query.Incidents.Api;

/// <summary>
/// One thing of an incident's strip (ADR 0058): a block its alerts are about, with the area its leading alert is about
/// on the thing's own page, and how it relates to the likely cause.
/// </summary>
/// <param name="Id">
/// The thing's ID, <c>kind:environment:name</c>, as its page and the thing summary name it; null for an uptime check
/// that no longer exists, which has no page.
/// </param>
/// <param name="Kind"><c>service</c>, <c>host</c>, <c>database</c>, <c>container</c>, or <c>check</c>.</param>
/// <param name="Name">The block's name as alerts name it; for a database server, its engine and server.</param>
/// <param name="Label">The name people say: a database server's server, a container's name, a check's name.</param>
/// <param name="Area">The area of the thing's page its leading alert is about, such as <c>blocking</c>.</param>
/// <param name="Health">
/// <c>Critical</c>, <c>Warning</c>, or <c>Ok</c>: the worst of its open alerts in the incident.
/// </param>
/// <param name="Alerts">How many of its alerts in the incident are open.</param>
/// <param name="AlertId">Its leading alert: the worst open one and of those the first, or the worst once all resolved.</param>
/// <param name="Rule">The leading alert's rule.</param>
/// <param name="Severity">The leading alert's severity.</param>
/// <param name="Value">The leading alert's latest measurement, in the rule's unit.</param>
/// <param name="Threshold">The threshold of the leading alert's severity.</param>
/// <param name="OpenedAt">When its first alert in the incident opened.</param>
/// <param name="Cause">Whether it is the likely cause.</param>
/// <param name="Via">
/// How it depends on the likely cause: <c>runs-on</c> when it runs on the cause's host, <c>calls</c> when it calls the
/// cause, <c>through</c> when it depends on it through another thing of the incident; null for the cause itself and
/// for a thing that does not depend on it.
/// </param>
/// <param name="DependedOnBy">How many other things of the incident depend on it, directly or through others.</param>
/// <param name="Opens">Whether the person may open the thing's page: whether they may view its kind's area.</param>
public sealed record IncidentThingResponse(
    string? Id,
    string Kind,
    string Name,
    string Label,
    string Area,
    string Health,
    int Alerts,
    Guid AlertId,
    string Rule,
    AlertSeverity Severity,
    double Value,
    double Threshold,
    DateTimeOffset OpenedAt,
    bool Cause,
    string? Via,
    int DependedOnBy,
    bool Opens);
