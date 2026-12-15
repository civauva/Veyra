using Veyra.Alerting.Alerts;
using Veyra.Alerting.Incidents;
using Veyra.Alerting.Notifications;
using Veyra.Core.Alerts;
using Veyra.Core.Things;

namespace Veyra.Alerting.Api;

/// <summary>One incident in the list of the Incidents screen, and at the top of its own screen (ADR 0026).</summary>
/// <param name="Id">The incident's ID.</param>
/// <param name="Number">Its number.</param>
/// <param name="Key">Its key, such as <c>INC-42</c>.</param>
/// <param name="Title">The headline of its first alert, or of the worst one that joined later.</param>
/// <param name="Environment">The environment of its alerts, if they name one.</param>
/// <param name="Severity">The worst severity of its alerts.</param>
/// <param name="State"><c>open</c>, <c>acknowledged</c>, or <c>resolved</c>.</param>
/// <param name="OpenedAt">When its first alert opened.</param>
/// <param name="AcknowledgedAt">When someone acknowledged it; <see langword="null"/> when nobody has.</param>
/// <param name="AcknowledgedBy">Who acknowledged it, by name.</param>
/// <param name="ResolvedAt">When its last alert resolved; <see langword="null"/> while any is open.</param>
/// <param name="AlertCount">How many alerts it groups.</param>
/// <param name="Blocks">
/// The blocks its alerts are about, each once, in the order their alerts joined: whole blocks, so the part is only a
/// container's host.
/// </param>
/// <param name="QuietSince">
/// Since when no alert of it is open, while it waits to see whether one opens again before it resolves (ADR 0064);
/// <see langword="null"/> while any alert is open, and once it resolved.
/// </param>
/// <param name="ResolvesAt">When it resolves if no alert of it opens again; set with <c>QuietSince</c>.</param>
public sealed record IncidentItemResponse(
    Guid Id,
    long Number,
    string Key,
    string Title,
    string? Environment,
    AlertSeverity Severity,
    string State,
    DateTimeOffset OpenedAt,
    DateTimeOffset? AcknowledgedAt,
    string? AcknowledgedBy,
    DateTimeOffset? ResolvedAt,
    int AlertCount,
    IReadOnlyList<AlertBlockResponse> Blocks,
    DateTimeOffset? QuietSince = null,
    DateTimeOffset? ResolvesAt = null)
{
    /// <summary>The item of a stored incident, as a person sees it.</summary>
    /// <param name="incident">The incident.</param>
    /// <param name="alerts">The alerts of it the person sees (ADR 0047), in the order they joined.</param>
    /// <param name="total">How many alerts it has; when the person sees fewer, its title and times are theirs.</param>
    /// <param name="quiet">How long a quiet incident waits before it resolves, which says when it resolves.</param>
    /// <param name="names">
    /// The display names (ADR 0072), which its title uses; its blocks keep the names in telemetry. None when left out.
    /// </param>
    /// <returns>The item.</returns>
    internal static IncidentItemResponse Of(
        Incident incident,
        IReadOnlyList<AlertListEntry> alerts,
        int total,
        TimeSpan quiet,
        ThingNames? names = null)
    {
        ArgumentNullException.ThrowIfNull(incident);
        ArgumentNullException.ThrowIfNull(alerts);

        var head = SeenIncident.Of(
            new SeenIncident(incident.Title, incident.Severity, incident.OpenedAt, incident.ResolvedAt),
            total,
            [.. alerts.Select(entry => entry.Alert)],
            NotificationMessages.Headline);

        // Over for them once every alert they see resolved, even while one they do not see is still open.
        var state = head.ResolvedAt is not null ? IncidentStatus.Resolved : incident.Status;
        var quietSince = state == IncidentStatus.Resolved ? null : incident.QuietSince;

        return new IncidentItemResponse(
            incident.Id,
            incident.Number,
            incident.Key,
            NotificationMessages.Speak(head.Title, alerts.Select(entry => entry.Alert.Subject), names),
            incident.Environment,
            head.Severity,
            IncidentStates.NameOf(state),
            head.OpenedAt,
            incident.AcknowledgedAt,
            incident.AcknowledgedByName,
            head.ResolvedAt,
            alerts.Count,
            [.. alerts.Select(entry => Whole(AlertBlockResponse.Of(entry.Alert))).Distinct()],
            quietSince,
            quietSince + quiet);
    }

    // A block as a whole: two disks of one host are one affected block. A container keeps its host, which tells
    // containers of one name apart (ADR 0018).
    private static AlertBlockResponse Whole(AlertBlockResponse block) =>
        block.Kind == "container" ? block : block with { Part = null };
}
