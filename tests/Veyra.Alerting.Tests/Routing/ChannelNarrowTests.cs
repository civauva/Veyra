using Veyra.Alerting.Incidents;
using Veyra.Alerting.Notifications;
using Veyra.Alerting.Routing;
using Veyra.Core.Alerts;
using Veyra.Core.Security;
using static Veyra.Alerting.Tests.Routing.ChannelHearingTests;

namespace Veyra.Alerting.Tests.Routing;

/// <summary>An incident as a message tells it to one channel's audience, when it is sent (ADR 0065).</summary>
public class ChannelNarrowTests
{
    private static readonly DateTimeOffset _noon = new(2026, 12, 7, 12, 0, 0, TimeSpan.Zero);

    private static readonly ReadScope _databasesTeam = new(
        new HashSet<string> { "production" },
        new VisibleBlocks(["database:production:microsoft.sql_server pg-main"]));

    [Fact]
    public void Narrow_TeamSeesOneOfTwoBlocks_NamesOnlyItsAlertWithItsTitleAndLevel()
    {
        var service = Service("payments", AlertSeverity.Critical);
        var database = Database("pg-main", AlertSeverity.Warning);
        var incident = Snapshot(service, database);

        var told = ChannelHearing.Narrow(Route(_databasesTeam), incident);

        Assert.NotNull(told);
        Assert.Equal(database.Id, Assert.Single(told.Alerts).Id);
        Assert.Equal(AlertSeverity.Warning, told.Incident.Severity);
        Assert.Equal(NotificationMessages.Headline(database), told.Incident.Title);
        Assert.Equal(NotificationMessages.Headline(database), told.Incident.FirstTitle);
        Assert.DoesNotContain("payments", told.Incident.Title, StringComparison.Ordinal);
    }

    [Fact]
    public void Narrow_EveryoneHearsEverything_KeepsTheIncidentsOwnTitles()
    {
        var incident = Snapshot(Service("payments"), Service("orders", AlertSeverity.Warning));

        var told = ChannelHearing.Narrow(Route(ReadScope.Everything), incident);

        Assert.Equal(2, told!.Alerts.Count);
        Assert.Equal("the incident's title", told.Incident.Title);
        Assert.Equal("the first title", told.Incident.FirstTitle);
        Assert.Equal(AlertSeverity.Critical, told.Incident.Severity);
    }

    [Fact]
    public void Narrow_NothingTheTeamSees_IsNothing()
    {
        var incident = Snapshot(Service("payments"));

        Assert.Null(ChannelHearing.Narrow(Route(_databasesTeam), incident));
    }

    [Fact]
    public void Narrow_CriticalThatCalmed_StillCountsAtItsWorstForACriticalOnlyChannel()
    {
        var calmed = Service("payments", AlertSeverity.Warning);
        var incident = Snapshot(calmed) with
        {
            Worst = new Dictionary<Guid, AlertSeverity> { [calmed.Id] = AlertSeverity.Critical },
        };

        var told = ChannelHearing.Narrow(Route(ReadScope.Everything) with { SendWarning = false }, incident);

        Assert.Equal(AlertSeverity.Critical, told!.Incident.Severity);
    }

    [Fact]
    public void Narrow_HeardButAtNoLevelItTakesNow_StillNamesWhatItHears()
    {
        var incident = Snapshot(Service("payments", AlertSeverity.Warning));

        var told = ChannelHearing.Narrow(Route(ReadScope.Everything) with { SendWarning = false }, incident);

        Assert.Single(told!.Alerts);
        Assert.Equal(AlertSeverity.Warning, told.Incident.Severity);
    }

    private static IncidentSnapshot Snapshot(params AlertState[] alerts) => new(
        new Incident(
            Guid.CreateVersion7(),
            42,
            "production",
            "the incident's title",
            alerts.Max(alert => alert.Severity),
            IncidentStatus.Open,
            _noon,
            null,
            null,
            null,
            null,
            _noon,
            FirstTitle: "the first title"),
        alerts);
}
