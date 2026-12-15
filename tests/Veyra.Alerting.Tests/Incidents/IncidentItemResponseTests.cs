using Veyra.Alerting.Alerts;
using Veyra.Alerting.Api;
using Veyra.Alerting.Incidents;
using Veyra.Core.Alerts;
using Veyra.Core.Things;

namespace Veyra.Alerting.Tests.Incidents;

public sealed class IncidentItemResponseTests
{
    private static readonly DateTimeOffset _noon = new(2026, 11, 26, 12, 0, 0, TimeSpan.Zero);
    private static readonly TimeSpan _quiet = TimeSpan.FromMinutes(5);

    [Fact]
    public void Of_TwoDisksOfAHostAndTwoContainersOfAName_ListsWholeBlocksOnce()
    {
        var incident = new Incident(
            Guid.CreateVersion7(),
            42,
            "production",
            "disk / on web-01 is 92% full",
            AlertSeverity.Warning,
            IncidentStatus.Open,
            _noon,
            null,
            null,
            null,
            null,
            _noon);

        var item = IncidentItemResponse.Of(
            incident,
            [
                Entry(AlertSubject.Host("web-01", "/")),
                Entry(AlertSubject.Host("web-01", "/var")),
                Entry(AlertSubject.Container("shop-api", "web-01")),
                Entry(AlertSubject.Container("shop-api", "web-02")),
            ],
            4,
            _quiet);

        Assert.Equal(("INC-42", "open", 4), (item.Key, item.State, item.AlertCount));
        Assert.Equal(
            [("host", (string?)null), ("container", "web-01"), ("container", "web-02")],
            item.Blocks.Select(block => (block.Kind, block.Part)));
    }

    [Fact]
    public void Of_HostWithADisplayName_TitlesTheIncidentWithIt()
    {
        var incident = new Incident(
            Guid.CreateVersion7(),
            44,
            "production",
            "disk / on web-01 is 92% full",
            AlertSeverity.Warning,
            IncidentStatus.Open,
            _noon,
            null,
            null,
            null,
            null,
            _noon);
        var names = new ThingNames([new ThingName(AlertBlockKind.Host, "web-01", "Web server")]);

        var item = IncidentItemResponse.Of(incident, [Entry(AlertSubject.Host("web-01", "/"))], 1, _quiet, names);

        Assert.Equal("disk / on Web server is 92% full", item.Title);
        Assert.Equal("web-01", Assert.Single(item.Blocks).Name);
    }

    [Fact]
    public void Of_PersonSeesSomeAlerts_TakesTitleSeverityAndTimesFromThoseSeen()
    {
        var incident = new Incident(
            Guid.CreateVersion7(),
            43,
            "production",
            "ledger logs 75% errors",
            AlertSeverity.Critical,
            IncidentStatus.Open,
            _noon,
            null,
            null,
            null,
            null,
            _noon);
        var seen = Entry(AlertSubject.Host("web-01", "/")) with
        {
            Alert = Entry(AlertSubject.Host("web-01", "/")).Alert with
            {
                OpenedAt = _noon.AddMinutes(1),
                ResolvedAt = _noon.AddMinutes(9),
            },
        };

        var item = IncidentItemResponse.Of(incident, [seen], 2, _quiet);

        Assert.Equal("disk / on web-01 is 92% full", item.Title);
        Assert.Equal(AlertSeverity.Warning, item.Severity);
        Assert.Equal(_noon.AddMinutes(1), item.OpenedAt);
        Assert.Equal(("resolved", _noon.AddMinutes(9)), (item.State, item.ResolvedAt));
    }

    [Fact]
    public void Of_PersonSeesEveryAlert_KeepsTheIncidentsOwnTitle()
    {
        var incident = new Incident(
            Guid.CreateVersion7(),
            44,
            "production",
            "the title it was given",
            AlertSeverity.Warning,
            IncidentStatus.Open,
            _noon,
            null,
            null,
            null,
            null,
            _noon);

        var item = IncidentItemResponse.Of(incident, [Entry(AlertSubject.Host("web-01", "/"))], 1, _quiet);

        Assert.Equal(("the title it was given", "open"), (item.Title, item.State));
    }

    [Fact]
    public void Of_QuietIncident_SaysSinceWhenAndWhenItResolves()
    {
        var incident = Incident() with { QuietSince = _noon.AddMinutes(10) };

        var item = IncidentItemResponse.Of(incident, [Entry(AlertSubject.Host("web-01", "/"))], 1, _quiet);

        Assert.Equal(
            ("open", _noon.AddMinutes(10), _noon.AddMinutes(15)),
            (item.State, item.QuietSince, item.ResolvesAt));
    }

    [Fact]
    public void Of_IncidentWithAnOpenAlert_HasNoQuietTimes()
    {
        var item = IncidentItemResponse.Of(Incident(), [Entry(AlertSubject.Host("web-01", "/"))], 1, _quiet);

        Assert.Null(item.QuietSince);
        Assert.Null(item.ResolvesAt);
    }

    [Fact]
    public void Of_QuietIncidentWhoseSeenAlertsAllResolved_IsResolvedForThePersonWithNoQuietTimes()
    {
        var incident = Incident() with { QuietSince = _noon.AddMinutes(10) };
        var seen = Entry(AlertSubject.Host("web-01", "/"));
        seen = seen with { Alert = seen.Alert with { ResolvedAt = _noon.AddMinutes(10) } };

        var item = IncidentItemResponse.Of(incident, [seen], 2, _quiet);

        Assert.Equal("resolved", item.State);
        Assert.Null(item.QuietSince);
        Assert.Null(item.ResolvesAt);
    }

    private static Incident Incident() => new(
        Guid.CreateVersion7(),
        42,
        "production",
        "disk / on web-01 is 92% full",
        AlertSeverity.Warning,
        IncidentStatus.Open,
        _noon,
        null,
        null,
        null,
        null,
        _noon);

    private static AlertListEntry Entry(AlertSubject subject) => new(
        new AlertState(
            Guid.CreateVersion7(),
            AlertRules.DiskSpace,
            "production",
            subject,
            AlertSeverity.Warning,
            0.92,
            0.92,
            0.9,
            TimeSpan.FromMinutes(5),
            _noon,
            _noon,
            null),
        AlertSeverity.Warning,
        null);
}
