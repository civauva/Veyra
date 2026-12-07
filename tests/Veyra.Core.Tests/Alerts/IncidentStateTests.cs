using Veyra.Core.Alerts;

namespace Veyra.Core.Tests.Alerts;

public sealed class IncidentStateTests
{
    private static readonly DateTimeOffset _noon = new(2026, 11, 26, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public void SeenBy_SomeAlertsHidden_TakesTitleAndTimesFromTheWorstAlertSeen()
    {
        var hidden = Alert(AlertSubject.Service("ledger"), AlertSeverity.Critical, _noon, null);
        var warning = Alert(AlertSubject.Host("web-01", "/"), AlertSeverity.Warning, _noon.AddMinutes(1), null);
        var later = Alert(AlertSubject.Host("web-01", "/var"), AlertSeverity.Warning, _noon.AddMinutes(2), null);
        var incident = Incident([hidden, warning, later], resolvedAt: null) with
        {
            Headlines = new Dictionary<Guid, string>
            {
                [hidden.Id] = "ledger logs 75% errors",
                [warning.Id] = "disk / on web-01 is 91% full",
                [later.Id] = "disk /var on web-01 is 92% full",
            },
        };

        var seen = incident.SeenBy(alert => alert.Subject.Kind == AlertBlockKind.Host);

        Assert.Equal([warning, later], seen.Alerts);
        Assert.Equal("disk / on web-01 is 91% full", seen.Title);
        Assert.Equal((_noon.AddMinutes(1), (DateTimeOffset?)null, "open"), (seen.OpenedAt, seen.ResolvedAt, seen.State));
    }

    [Fact]
    public void SeenBy_EveryAlertSeenHasResolved_IsResolvedForThemWhenTheLastResolved()
    {
        var hidden = Alert(AlertSubject.Service("ledger"), AlertSeverity.Critical, _noon, null);
        var seenAlert = Alert(AlertSubject.Host("web-01", "/"), AlertSeverity.Warning, _noon, _noon.AddMinutes(7));

        var seen = Incident([hidden, seenAlert], resolvedAt: null)
            .SeenBy(alert => alert.Subject.Kind == AlertBlockKind.Host);

        Assert.Equal((_noon.AddMinutes(7), "resolved"), (seen.ResolvedAt, seen.State));
    }

    [Fact]
    public void SeenBy_EveryAlertSeen_KeepsTheIncidentAsItIs()
    {
        var one = Alert(AlertSubject.Service("ledger"), AlertSeverity.Critical, _noon, null);

        var seen = Incident([one], resolvedAt: null).SeenBy(_ => true);

        Assert.Equal(("the incident's own title", _noon, "open"), (seen.Title, seen.OpenedAt, seen.State));
    }

    private static IncidentState Incident(IReadOnlyList<AlertState> alerts, DateTimeOffset? resolvedAt) => new(
        Guid.CreateVersion7(),
        51,
        "production",
        _noon,
        resolvedAt,
        alerts,
        "the incident's own title");

    private static AlertState Alert(
        AlertSubject subject,
        AlertSeverity severity,
        DateTimeOffset openedAt,
        DateTimeOffset? resolvedAt) => new(
        Guid.CreateVersion7(),
        "disk-space",
        "production",
        subject,
        severity,
        0.91,
        0.91,
        0.9,
        TimeSpan.FromMinutes(5),
        openedAt,
        openedAt,
        resolvedAt);
}
