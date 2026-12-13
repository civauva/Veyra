using Veyra.Core.Alerts;
using Veyra.Query.Overview.Headline.Api;

namespace Veyra.Query.Overview.Headline;

/// <summary>
/// What changed since the person last looked (ADR 0081): alerts that opened or resolved, and things that went quiet.
/// Only changes of state, never raw events, and never advice. Pure.
/// </summary>
internal static class HeadlineChanges
{
    /// <summary>The most changes the timeline shows; the newest are kept.</summary>
    public const int Most = 12;

    /// <summary>The changes in the window, newest first.</summary>
    /// <param name="alerts">The alerts open now or resolved within the window.</param>
    /// <param name="quiet">The things that stopped reporting, with when they were last heard from.</param>
    /// <param name="since">The start of the window: the last look.</param>
    /// <param name="now">Now.</param>
    /// <returns>At most <see cref="Most"/> changes.</returns>
    public static IReadOnlyList<HeadlineChangeResponse> Since(
        IReadOnlyList<AlertState> alerts,
        IReadOnlyList<QuietThing> quiet,
        DateTimeOffset since,
        DateTimeOffset now)
    {
        ArgumentNullException.ThrowIfNull(alerts);
        ArgumentNullException.ThrowIfNull(quiet);

        bool Within(DateTimeOffset at) => at >= since && at <= now;

        var worth = alerts.Where(alert => alert.Severity >= AlertSeverity.Warning).ToList();
        var opened = worth
            .Where(alert => Within(alert.OpenedAt))
            .Select(alert => Change(alert.OpenedAt, "opened", alert));
        var resolved = worth
            .Where(alert => alert.ResolvedAt is { } at && Within(at))
            .Select(alert => Change(alert.ResolvedAt!.Value, "resolved", alert));
        var silent = quiet
            .Where(thing => Within(thing.LastSeen))
            .Select(thing => new HeadlineChangeResponse(thing.LastSeen, "quiet", null, thing.Kind, thing.Name, null, null, thing.Id));

        return [.. opened.Concat(resolved).Concat(silent).OrderByDescending(change => change.At).Take(Most)];
    }

    private static HeadlineChangeResponse Change(DateTimeOffset at, string kind, AlertState alert) =>
        new(
            at,
            kind,
            alert.Severity == AlertSeverity.Critical ? "critical" : "warning",
            alert.Subject.KindName,
            alert.Subject.Name,
            alert.Rule,
            alert.Id);
}
