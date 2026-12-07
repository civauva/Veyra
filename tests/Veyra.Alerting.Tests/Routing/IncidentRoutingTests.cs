using Veyra.Alerting.Notifications;
using Veyra.Alerting.Routing;
using Veyra.Core.Alerts;
using Veyra.Core.Security;
using static Veyra.Alerting.Tests.Routing.ChannelHearingTests;

namespace Veyra.Alerting.Tests.Routing;

/// <summary>ADR 0064's table read per channel: which channels are told what, and when (ADR 0065).</summary>
public class IncidentRoutingTests
{
    private static readonly DateTimeOffset _noon = new(2026, 12, 7, 12, 0, 0, TimeSpan.Zero);

    private static readonly DateTimeOffset _night = new(2026, 12, 7, 23, 0, 0, TimeSpan.Zero);

    private static readonly ReadScope _webTeam = new(
        new HashSet<string> { "production" },
        new VisibleBlocks(["service:production:orders"]));

    private static readonly QuietHours _nights = new(new TimeOnly(22, 0), new TimeOnly(7, 0), "UTC", false);

    [Fact]
    public void Joined_NewIncident_OpensForTheChannelsItCountsForAfterTheirWait()
    {
        var everyone = Route(ReadScope.Everything);
        var web = Route(_webTeam);
        var critical = Route(ReadScope.Everything) with { SendWarning = false };
        var alert = Member(Service("orders", AlertSeverity.Warning));

        var dues = IncidentRouting.Joined([everyone, web, critical], alert, [], _noon);

        Assert.Equal(
            [
                new ChannelDue(everyone.ChannelId, _noon.AddMinutes(5)),
                new ChannelDue(web.ChannelId, _noon.AddMinutes(5)),
            ],
            dues.Opened);
        Assert.Empty(dues.Critical);
    }

    [Fact]
    public void Joined_FirstAlertTheTeamSees_OpensForTheTeamThoughTheIncidentWasOpenForOthers()
    {
        var everyone = Route(ReadScope.Everything);
        var web = Route(_webTeam);
        var before = Member(Service("payments", AlertSeverity.Warning));

        var dues = IncidentRouting.Joined(
            [everyone, web],
            Member(Service("orders", AlertSeverity.Warning)),
            [before],
            _noon);

        Assert.Equal([new ChannelDue(web.ChannelId, _noon.AddMinutes(5))], dues.Opened);
        Assert.Empty(dues.Critical);
    }

    [Fact]
    public void Joined_CriticalAfterAWarningTheChannelHeard_BecomesCriticalForIt()
    {
        var everyone = Route(ReadScope.Everything);
        var before = Member(Service("orders", AlertSeverity.Warning));

        var dues = IncidentRouting.Joined([everyone], Member(Service("payments")), [before], _noon);

        Assert.Empty(dues.Opened);
        Assert.Equal([new ChannelDue(everyone.ChannelId, _noon.AddMinutes(2))], dues.Critical);
    }

    [Fact]
    public void Joined_CriticalTheTeamDoesNotSee_LeavesTheTeamAsItWas()
    {
        var web = Route(_webTeam);
        var before = Member(Service("orders", AlertSeverity.Warning));

        var dues = IncidentRouting.Joined([web], Member(Service("payments")), [before], _noon);

        Assert.Empty(dues.Opened);
        Assert.Empty(dues.Critical);
    }

    [Fact]
    public void Joined_IncidentAlreadyCriticalForTheChannel_TellsItNothingMore()
    {
        var everyone = Route(ReadScope.Everything);

        var dues = IncidentRouting.Joined([everyone], Member(Service("payments")), [Member(Service("orders"))], _noon);

        Assert.Empty(dues.Opened);
        Assert.Empty(dues.Critical);
    }

    [Fact]
    public void Joined_WarningInQuietHours_OpensWhenTheyEndButACriticalGoesAfterItsWait()
    {
        var quiet = Route(ReadScope.Everything) with { Quiet = _nights };

        var warning = IncidentRouting.Joined([quiet], Member(Service("orders", AlertSeverity.Warning)), [], _night);
        var critical = IncidentRouting.Joined([quiet], Member(Service("orders")), [], _night);

        Assert.Equal(_noon.AddDays(1).AddHours(-5), Assert.Single(warning.Opened).At);
        Assert.Equal(_night.AddMinutes(2), Assert.Single(critical.Opened).At);
    }

    [Fact]
    public void Joined_EveryAlertChannel_IsLeftToTheAlertsOwnMessages()
    {
        var alerts = Route(ReadScope.Everything) with { Send = ChannelSendMode.Alert };

        var dues = IncidentRouting.Joined([alerts], Member(Service("orders")), [], _noon);

        Assert.Empty(dues.Opened);
        Assert.Empty(dues.Critical);
    }

    [Fact]
    public void Raised_WarningBecomesCritical_IsCriticalForChannelsThatHeardTheWarningAndOpenedForCriticalOnly()
    {
        var everyone = Route(ReadScope.Everything);
        var critical = Route(ReadScope.Everything) with { SendWarning = false };
        var web = Route(_webTeam);
        var warning = Service("payments", AlertSeverity.Warning);

        var dues = IncidentRouting.Raised(
            [everyone, critical, web],
            new IncidentMember(warning, AlertSeverity.Warning),
            warning with { Severity = AlertSeverity.Critical },
            [],
            _noon);

        Assert.Equal([new ChannelDue(critical.ChannelId, _noon.AddMinutes(2))], dues.Opened);
        Assert.Equal([new ChannelDue(everyone.ChannelId, _noon.AddMinutes(2))], dues.Critical);
    }

    [Fact]
    public void Raised_IncidentAlreadyCriticalForTheChannelFromAnotherAlert_TellsItNothingMore()
    {
        var everyone = Route(ReadScope.Everything);
        var warning = Service("payments", AlertSeverity.Warning);

        var dues = IncidentRouting.Raised(
            [everyone],
            new IncidentMember(warning, AlertSeverity.Warning),
            warning with { Severity = AlertSeverity.Critical },
            [Member(Service("orders"))],
            _noon);

        Assert.Empty(dues.Opened);
        Assert.Empty(dues.Critical);
    }

    [Fact]
    public void Raised_AlertThatWasCriticalBeforeAndEased_TellsNothingMore()
    {
        var everyone = Route(ReadScope.Everything);
        var eased = Service("payments", AlertSeverity.Warning);

        var dues = IncidentRouting.Raised(
            [everyone],
            new IncidentMember(eased, AlertSeverity.Critical),
            eased with { Severity = AlertSeverity.Critical },
            [],
            _noon);

        Assert.Empty(dues.Opened);
        Assert.Empty(dues.Critical);
    }

    [Fact]
    public void Told_WarningIncidentAtNight_WaitsForTheMorningAndACriticalGoesAtOnce()
    {
        var quiet = Route(ReadScope.Everything) with { Quiet = _nights };
        var web = Route(_webTeam) with { Quiet = _nights };
        var silent = Route(null);
        var members = new[] { Member(Service("orders", AlertSeverity.Warning)), Member(Service("payments")) };

        var dues = IncidentRouting.Told([quiet, web, silent], members, _night);

        Assert.Equal(
            [new ChannelDue(quiet.ChannelId, _night), new ChannelDue(web.ChannelId, _noon.AddDays(1).AddHours(-5))],
            dues);
    }

    [Fact]
    public void CriticalFor_Reminders_GoOnlyToChannelsForWhichTheIncidentIsCritical()
    {
        var everyone = Route(ReadScope.Everything);
        var web = Route(_webTeam);
        var alerts = Route(ReadScope.Everything) with { Send = ChannelSendMode.Alert };
        var members = new[] { Member(Service("orders", AlertSeverity.Warning)), Member(Service("payments")) };

        Assert.Equal([everyone.ChannelId], IncidentRouting.CriticalFor([everyone, web, alerts], members));
    }

    [Fact]
    public void Counted_IncidentChannels_PairsEachWithTheAlertsThatCountForIt()
    {
        var everyone = Route(ReadScope.Everything);
        var web = Route(_webTeam);
        var alerts = Route(ReadScope.Everything) with { Send = ChannelSendMode.Alert };
        var orders = Member(Service("orders", AlertSeverity.Warning));
        var payments = Member(Service("payments"));

        Assert.Equal(
            [
                new CountedAlert(everyone.ChannelId, orders.Alert.Id),
                new CountedAlert(everyone.ChannelId, payments.Alert.Id),
                new CountedAlert(web.ChannelId, orders.Alert.Id),
            ],
            IncidentRouting.Counted([everyone, web, alerts], [orders, payments]));
    }

    [Fact]
    public void AlertMessage_EveryAlertChannelsThatCountIt_AfterTheirWaitAndQuietHours()
    {
        var alerts = Route(ReadScope.Everything) with { Send = ChannelSendMode.Alert, Quiet = _nights };
        var web = Route(_webTeam) with { Send = ChannelSendMode.Alert };
        var incident = Route(ReadScope.Everything);
        var warning = Service("payments", AlertSeverity.Warning);

        var dues = IncidentRouting.AlertMessage([alerts, web, incident], warning, AlertSeverity.Warning, _night);

        Assert.Equal([new ChannelDue(alerts.ChannelId, _noon.AddDays(1).AddHours(-5))], dues);
    }

    [Fact]
    public void AlertEnded_ChannelsThatHearTheAlert_AtOnceForACriticalAndAfterQuietHoursForAWarning()
    {
        var alerts = Route(ReadScope.Everything) with { Send = ChannelSendMode.Alert, Quiet = _nights };
        var web = Route(_webTeam) with { Send = ChannelSendMode.Alert };
        var warning = Service("payments", AlertSeverity.Warning);

        Assert.Equal(
            [new ChannelDue(alerts.ChannelId, _noon.AddDays(1).AddHours(-5))],
            IncidentRouting.AlertEnded([alerts, web], new IncidentMember(warning, AlertSeverity.Warning), _night));
        Assert.Equal(
            [new ChannelDue(alerts.ChannelId, _night)],
            IncidentRouting.AlertEnded([alerts, web], new IncidentMember(warning, AlertSeverity.Critical), _night));
    }
}
