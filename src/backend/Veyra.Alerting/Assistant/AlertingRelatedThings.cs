using Veyra.Alerting.Advice;
using Veyra.Alerting.Notifications;
using Veyra.Core.Alerts;
using Veyra.Core.Assistant;
using Veyra.Core.Security;
using Veyra.Core.Things;

namespace Veyra.Alerting.Assistant;

/// <summary>
/// What the Alerting module knows belongs with a thing (ADR 0070): its open alerts and who may act on them, its rows of
/// the Advice list, and for Admins the settings its figures are read against.
/// </summary>
/// <param name="alerts">The alerts, open and recently resolved.</param>
/// <param name="advice">Counts the thing's rows of the Advice list the person may see.</param>
/// <param name="clock">The time now.</param>
internal sealed class AlertingRelatedThings(IAlertStates alerts, AdviceReader advice, TimeProvider clock)
    : IRelatedThings
{
    // Enough alerts to say what is wrong; the rest are one click away on the thing's page.
    private const int _maxAlerts = 3;

    /// <inheritdoc />
    public async Task<RelatedThings> ReadAsync(
        ThingId thing,
        CallerAccess access,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(thing);
        ArgumentNullException.ThrowIfNull(access);

        var links = new List<RelatedLink>();
        var fixes = new List<RelatedFix>();
        var now = clock.GetUtcNow();

        if (access.May(AccessArea.Alerts, AreaLevel.View) && AlertSubject.TryParseKind(thing.Kind, out var kind))
        {
            var open = Open(await alerts.ListAsync(now, cancellationToken), thing, kind, access.Scope);
            var mayAct = access.May(AccessArea.Alerts, AreaLevel.Edit);

            foreach (var alert in open.Take(_maxAlerts))
            {
                var title = NotificationMessages.Headline(alert);

                links.Add(new RelatedLink(
                    title,
                    $"/alerts/{alert.Id}",
                    $"{alert.Severity} alert, open for {Duration(now - alert.OpenedAt)}",
                    alert.Severity == AlertSeverity.Critical ? 90 : 80));
                fixes.Add(new RelatedFix(
                    alert.Id,
                    alert.Rule,
                    alert.Subject.Part,
                    title,
                    alert.Severity.ToString(),
                    mayAct,
                    mayAct ? null : $"An Editor of a team that sees {thing.Name}, or an Admin"));
            }
        }

        var count = await advice.CountAsync(thing, access, cancellationToken);

        if (count > 0)
        {
            links.Add(new RelatedLink(
                "Advice",
                $"/advice?thing={Uri.EscapeDataString(thing.ToString())}",
                count == 1 ? "One suggestion to make it run better" : $"{count} suggestions to make it run better",
                40,
                count));
        }

        if (access.IsAdmin)
        {
            links.Add(new RelatedLink(
                "Alert levels",
                "/settings?section=Rules",
                "The limits this page's figures are read against",
                10,
                Needs: "Admin"));
        }

        return new RelatedThings(links, fixes);
    }

    /// <summary>The thing's open alerts the person sees, the critical first, then the oldest. Pure.</summary>
    /// <param name="alerts">Alerts, open and resolved.</param>
    /// <param name="thing">The thing.</param>
    /// <param name="kind">Its kind of block.</param>
    /// <param name="scope">What the person sees.</param>
    /// <returns>The alerts.</returns>
    internal static IReadOnlyList<AlertState> Open(
        IEnumerable<AlertState> alerts,
        ThingId thing,
        AlertBlockKind kind,
        ReadScope scope) =>
    [
        .. alerts
            .Where(alert => alert.ResolvedAt is null
                && alert.Subject.Kind == kind
                && string.Equals(alert.Subject.Name, thing.Name, StringComparison.Ordinal)
                && (thing.EnvironmentOrNull is null
                    || alert.Environment is null
                    || alert.Environment == thing.EnvironmentOrNull)
                && scope.SeesBlock(alert.Subject.Kind, alert.Environment, alert.Subject.Name))
            .OrderByDescending(alert => alert.Severity)
            .ThenBy(alert => alert.OpenedAt),
    ];

    // How long, in the largest whole unit: "40 minutes", "3 hours", "2 days".
    private static string Duration(TimeSpan span) => span switch
    {
        { TotalDays: >= 2 } => $"{(int)span.TotalDays} days",
        { TotalHours: >= 2 } => $"{(int)span.TotalHours} hours",
        { TotalMinutes: >= 2 } => $"{(int)span.TotalMinutes} minutes",
        _ => "a minute",
    };
}
