using Veyra.Core.Alerts;
using Veyra.Core.Security;
using Veyra.Core.Things;
using Veyra.Core.Topology;
using Veyra.Core.Uptime;
using Veyra.Query.Incidents.Api;
using Veyra.Query.Things;

namespace Veyra.Query.Incidents;

/// <summary>
/// Reads an incident's row and strip (ADR 0058), as <see cref="ThingReader"/> reads a thing's: the incident from the
/// Alerting module through <see cref="IIncidentReader"/>, which blocks run on which hosts, the calls counted over its
/// window (ADR 0043), and the checks when a check is in it. Each thing then reads its own area through its own
/// endpoints.
/// </summary>
/// <remarks>
/// Every read is bounded: one incident, the links kept in memory, and the calls of at most the last seven days of its
/// window, added up per minute when they were stored. The calls are read only when a service could call another
/// thing of the incident.
/// </remarks>
/// <param name="incidents">The incidents.</param>
/// <param name="relations">Which blocks run on which hosts.</param>
/// <param name="calls">The calls counted per minute.</param>
/// <param name="clock">The clock that decides what now is.</param>
/// <param name="uptime">The uptime checks; null when the Uptime module is not part of the host.</param>
internal sealed class IncidentSummaryBuilder(
    IIncidentReader incidents,
    BlockRelations relations,
    ICallCounts calls,
    TimeProvider clock,
    IUptimeHealth? uptime = null)
{
    // The calls are kept a week (ADR 0043); a longer incident reads its last week.
    private static readonly TimeSpan _callsKept = TimeSpan.FromDays(7);

    /// <summary>Reads the summary of one incident.</summary>
    /// <param name="id">The incident's ID.</param>
    /// <param name="access">The person's access: what they see, and which kinds of thing they may open.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>
    /// The summary, or null when no incident has the ID, it is of an environment the person does not see, or none of
    /// its alerts is about a block they see (ADR 0047).
    /// </returns>
    public async Task<IncidentSummaryResponse?> BuildAsync(
        Guid id,
        CallerAccess access,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(access);

        var scope = access.Scope;

        if (await incidents.GetAsync(id, cancellationToken) is not { } incident || !scope.Sees(incident.Environment))
        {
            return null;
        }

        // Only the alerts about blocks the person sees, with the title and times they make; an incident with none of
        // them is, for them, not there.
        incident = incident.SeenBy(alert => scope.SeesBlock(alert.Subject.Kind, alert.Environment, alert.Subject.Name));

        if (incident.Alerts.Count == 0)
        {
            return null;
        }

        var links = await relations.ListLinksAsync(cancellationToken);
        var counted = await CallsAsync(incident, scope, cancellationToken);
        var checks = uptime is not null && incident.Alerts.Any(alert => alert.Subject.Kind == AlertBlockKind.Check)
            ? await uptime.ListAsync(cancellationToken)
            : [];
        var things = IncidentThings.Of(incident, links, counted, checks, kind => ThingAccess.Reads(access, kind));
        var open = incident.Alerts.Where(alert => alert.ResolvedAt is null).ToList();

        return new IncidentSummaryResponse(
            incident.Id,
            incident.Key,
            incident.Title,
            incident.State,
            ThingAreas.HealthOfThing(open.Select(alert => alert.Severity)),
            incident.Environment,
            incident.OpenedAt,
            incident.ResolvedAt,
            incident.AcknowledgedAt,
            incident.AcknowledgedBy,
            open.Count(alert => alert.Severity == AlertSeverity.Critical),
            open.Count(alert => alert.Severity == AlertSeverity.Warning),
            things.Reason,
            things.Items);
    }

    // The calls of the incident's window, of its environment; none when no service of it could call another thing.
    private async Task<IReadOnlyList<CallCount>> CallsAsync(
        IncidentState incident,
        ReadScope scope,
        CancellationToken cancellationToken)
    {
        var blocks = IncidentComponents.Affected(incident);

        if (blocks.Count < 2 || !blocks.Any(block => block.Kind == AlertBlockKind.Service))
        {
            return [];
        }

        var window = IncidentWindow.Of(incident, clock.GetUtcNow());
        var from = window.From < window.To - _callsKept ? window.To - _callsKept : window.From;

        return await calls.ListAsync(from, window.To, scope.Narrow(incident.Environment), cancellationToken);
    }
}
