using Veyra.Alerting.Notifications;
using Veyra.Alerting.Routing;
using Veyra.Core.Alerts;
using Veyra.Core.Security;

namespace Veyra.Alerting.Tests.Routing;

/// <summary>Which alerts of an incident count for a channel, and its level for the channel (ADR 0065).</summary>
public class ChannelHearingTests
{
    private static readonly DateTimeOffset _noon = new(2026, 12, 7, 12, 0, 0, TimeSpan.Zero);

    private static readonly ReadScope _databasesTeam = new(
        new HashSet<string> { "production" },
        new VisibleBlocks(["database:production:microsoft.sql_server pg-main"]));

    [Fact]
    public void For_EveryoneChannel_CountsEveryAlertAtTheWorstLevel()
    {
        var route = Route(ReadScope.Everything);
        var alerts = new[] { Member(Service("orders"), AlertSeverity.Warning), Member(Database("pg-main")) };

        var heard = ChannelHearing.For(route, alerts);

        Assert.NotNull(heard);
        Assert.Equal(2, heard.Alerts.Count);
        Assert.Equal(AlertSeverity.Critical, heard.Level);
    }

    [Fact]
    public void For_TeamChannel_CountsOnlyTheTeamsBlocksAtTheirLevel()
    {
        var route = Route(_databasesTeam);
        var alerts = new[] { Member(Service("orders")), Member(Database("pg-main"), AlertSeverity.Warning) };

        var heard = ChannelHearing.For(route, alerts);

        Assert.Equal("microsoft.sql_server pg-main", Assert.Single(heard!.Alerts).Subject.Name);
        Assert.Equal(AlertSeverity.Warning, heard.Level);
    }

    [Fact]
    public void For_NothingInTheScope_IsNull()
    {
        Assert.Null(ChannelHearing.For(Route(_databasesTeam), [Member(Service("orders"))]));
    }

    [Fact]
    public void For_AudienceThatHearsNothing_IsNull()
    {
        // A gone team, a team that may not view Alerts, and a person whose account is off have no scope.
        Assert.Null(ChannelHearing.For(Route(null), [Member(Service("orders"))]));
    }

    [Fact]
    public void For_ChannelOfSomeAreas_CountsOnlyThoseAreas()
    {
        var route = Route(ReadScope.Everything) with { Areas = new HashSet<AlertArea> { AlertArea.Hosts } };
        var disk = Member(Alert("disk-space", AlertSubject.Host("web-01", "/var"), AlertSeverity.Warning));

        var heard = ChannelHearing.For(route, [Member(Service("orders")), disk]);

        Assert.Equal("disk-space", Assert.Single(heard!.Alerts).Rule);
        Assert.Equal(AlertSeverity.Warning, heard.Level);
    }

    [Fact]
    public void For_ChannelOfCriticalOnly_LeavesWarningsOut()
    {
        var route = Route(ReadScope.Everything) with { SendWarning = false };

        Assert.Null(ChannelHearing.For(route, [Member(Service("orders"), AlertSeverity.Warning)]));
        Assert.Equal(
            AlertSeverity.Critical,
            ChannelHearing.For(
                route,
                [Member(Service("orders"), AlertSeverity.Warning, worst: AlertSeverity.Critical)])!
                .Level);
    }

    [Fact]
    public void For_ChannelOfWarningOnly_IsWarningForAnAlertThatWasCriticalAndEased()
    {
        var route = Route(ReadScope.Everything) with { SendCritical = false };

        Assert.Null(ChannelHearing.For(route, [Member(Service("orders"))]));
        Assert.Equal(
            AlertSeverity.Warning,
            ChannelHearing.For(
                route,
                [Member(Service("orders"), AlertSeverity.Warning, worst: AlertSeverity.Critical)])!
                .Level);
    }

    [Fact]
    public void For_PersonFollowingSomeThings_CountsOnlyFollowedBlocksTheySee()
    {
        var route = Route(ReadScope.Everything) with
        {
            Follows = new HashSet<FollowedBlock>
            {
                new(AlertBlockKind.Service, "production", "orders"),
                new(AlertBlockKind.Host, "production", "web-01"),
            },
        };
        var disk = Member(Alert("disk-space", AlertSubject.Host("web-01", "/var"), AlertSeverity.Warning));

        var heard = ChannelHearing.For(route, [Member(Service("orders")), Member(Service("payments")), disk]);

        Assert.Equal(["orders", "web-01"], heard!.Alerts.Select(alert => alert.Subject.Name));
    }

    [Fact]
    public void For_PersonFollowingABlockTheyCannotSee_HearsNothingOfIt()
    {
        var route = Route(_databasesTeam) with
        {
            Follows = new HashSet<FollowedBlock> { new(AlertBlockKind.Service, "production", "orders") },
        };

        Assert.Null(ChannelHearing.For(route, [Member(Service("orders"))]));
    }

    [Fact]
    public void For_FollowedBlockInAnotherEnvironment_IsNotTheSameBlock()
    {
        var route = Route(ReadScope.Everything) with
        {
            Follows = new HashSet<FollowedBlock> { new(AlertBlockKind.Service, "staging", "orders") },
        };

        Assert.Null(ChannelHearing.For(route, [Member(Service("orders"))]));
    }

    [Fact]
    public void Counts_AlertOfALevelTheChannelTakes_InItsScopeAndAreas()
    {
        var route = Route(_databasesTeam) with { SendWarning = false };

        Assert.True(ChannelHearing.Counts(route, Database("pg-main"), AlertSeverity.Critical));
        Assert.False(ChannelHearing.Counts(route, Database("pg-main"), AlertSeverity.Warning));
        Assert.False(ChannelHearing.Counts(route, Database("pg-main"), AlertSeverity.Advice));
        Assert.False(ChannelHearing.Counts(route, Service("orders"), AlertSeverity.Critical));
    }

    internal static ChannelRoute Route(ReadScope? scope) => new(
        Guid.CreateVersion7(),
        ChannelSendMode.Incident,
        SendCritical: true,
        SendWarning: true,
        SendResolved: true,
        Areas: null,
        Scope: scope,
        Follows: null,
        WaitCritical: TimeSpan.FromMinutes(2),
        WaitWarning: TimeSpan.FromMinutes(5),
        RemindHours: 4,
        Quiet: null,
        Zone: TimeZoneInfo.Utc);

    internal static IncidentMember Member(
        AlertState alert,
        AlertSeverity? severity = null,
        AlertSeverity? worst = null)
    {
        var now = alert with { Severity = severity ?? alert.Severity };

        return new IncidentMember(now, worst ?? now.Severity);
    }

    internal static AlertState Service(string name, AlertSeverity severity = AlertSeverity.Critical) =>
        Alert("error-rate", AlertSubject.Service(name), severity);

    internal static AlertState Database(string server, AlertSeverity severity = AlertSeverity.Critical) =>
        Alert("db-blocking", AlertSubject.Database($"microsoft.sql_server {server}"), severity);

    internal static AlertState Alert(string rule, AlertSubject subject, AlertSeverity severity) => new(
        Guid.CreateVersion7(),
        rule,
        "production",
        subject,
        severity,
        1,
        1,
        1,
        TimeSpan.FromMinutes(5),
        _noon,
        _noon,
        null);
}
