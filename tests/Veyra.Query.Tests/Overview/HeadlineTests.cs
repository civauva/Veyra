using Veyra.Core.Alerts;
using Veyra.Core.Uptime;
using Veyra.Query.Home;
using Veyra.Query.Overview.Headline;

namespace Veyra.Query.Tests.Overview;

/// <summary>
/// The Overview's headline (ADR 0081): open alerts grouped into problems, the verdict in words, what changed since the
/// last look, and what is coming. Pure; no database.
/// </summary>
public class HeadlineTests
{
    private static readonly DateTimeOffset _now = new(2026, 12, 13, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Group_AlertsOfOneIncident_AreOneProblemLedByItsWorstAlert()
    {
        var incident = Guid.NewGuid();
        var log = Alert("db-log-full", "microsoft.sql_server VPower_2_DB", AlertSeverity.Critical, hoursAgo: 34);
        var errors = Alert("error-rate", "orders-worker", AlertSeverity.Warning, hoursAgo: 2);
        var alone = Alert("latency-p95", "checkout-api", AlertSeverity.Warning, hoursAgo: 1);

        var problems = HeadlineProblems.Group(
            [errors, alone, log],
            new Dictionary<Guid, Guid> { [log.Id] = incident, [errors.Id] = incident },
            new Dictionary<Guid, IncidentState>());

        Assert.Equal(2, problems.Count);
        Assert.Equal(log.Id, problems[0].Lead.Id);
        Assert.Equal(incident, problems[0].IncidentId);
        Assert.Equal(["orders-worker"], problems[0].Others);
        Assert.Equal(alone.Id, problems[1].Lead.Id);
        Assert.Null(problems[1].IncidentId);
    }

    [Fact]
    public void Group_AdviceAndResolved_AreNeverProblems()
    {
        var advice = Alert("db-vlf-count", "microsoft.sql_server a", AlertSeverity.Advice, hoursAgo: 1);
        var resolved = Alert("error-rate", "orders", AlertSeverity.Critical, hoursAgo: 3) with
        {
            ResolvedAt = _now.AddHours(-1),
        };

        Assert.Empty(HeadlineProblems.Group([advice, resolved], new Dictionary<Guid, Guid>(), new Dictionary<Guid, IncidentState>()));
    }

    [Fact]
    public void Group_SameLevel_PutsTheOneNobodyIsOnFirst()
    {
        var taken = Guid.NewGuid();
        var older = Alert("error-rate", "billing", AlertSeverity.Warning, hoursAgo: 5);
        var newer = Alert("error-rate", "orders", AlertSeverity.Warning, hoursAgo: 1);

        var problems = HeadlineProblems.Group(
            [older, newer],
            new Dictionary<Guid, Guid> { [older.Id] = taken },
            new Dictionary<Guid, IncidentState> { [taken] = Incident(taken, "Ana") });

        Assert.Equal([newer.Id, older.Id], problems.Select(problem => problem.Lead.Id));
        Assert.Equal("Ana", problems[1].AcknowledgedBy);
    }

    [Theory]
    [InlineData(0, 0, "ok", "Nothing is watched here yet.")]
    [InlineData(14, 0, "ok", "All 14 are healthy.")]
    [InlineData(1, 0, "ok", "The one thing watched is healthy.")]
    [InlineData(14, 2, "warning", "Two things stopped reporting.")]
    [InlineData(14, 1, "warning", "One thing stopped reporting.")]
    public void Verdict_NoProblem_SaysHowTheWatchedThingsStand(int total, int silent, string level, string sentence)
    {
        var verdict = HeadlineWords.Verdict(total, silent, []);

        Assert.Equal((level, sentence), (verdict.Level, verdict.Sentence));
    }

    [Fact]
    public void Verdict_OneCriticalNobodyOnAndOneTakenWarning_SaysTwoNeedYouAndWhoIsOnIt()
    {
        var verdict = HeadlineWords.Verdict(
            14,
            0,
            [
                Problem(AlertSeverity.Critical, null),
                Problem(AlertSeverity.Warning, "Ana"),
            ]);

        Assert.Equal("critical", verdict.Level);
        Assert.Equal("Two things need you.", verdict.Sentence);
        Assert.Equal("One is critical and nobody is on it yet.", verdict.Detail);
    }

    [Theory]
    [InlineData(AlertSeverity.Critical, null, "It is critical and nobody is on it yet.")]
    [InlineData(AlertSeverity.Critical, "Ana", "It is critical, and Ana is on it.")]
    [InlineData(AlertSeverity.Warning, null, "It is a warning and nobody is on it yet.")]
    public void Verdict_OneProblem_SaysItsLevelAndWhoIsOnIt(AlertSeverity level, string? by, string detail)
    {
        var verdict = HeadlineWords.Verdict(14, 0, [Problem(level, by)]);

        Assert.Equal(("One thing needs you.", detail), (verdict.Sentence, verdict.Detail));
    }

    [Fact]
    public void Verdict_ThreeWarningsAllTaken_SaysSomeoneIsOnEach()
    {
        var verdict = HeadlineWords.Verdict(
            14,
            0,
            [Problem(AlertSeverity.Warning, "Ana"), Problem(AlertSeverity.Warning, "Ben"), Problem(AlertSeverity.Warning, "Ana")]);

        Assert.Equal("warning", verdict.Level);
        Assert.Equal("Three things need you.", verdict.Sentence);
        Assert.Equal("All are warnings, and someone is on each.", verdict.Detail);
    }

    [Fact]
    public void Changes_SinceTheLastLook_AreTheOpenedResolvedAndQuietNewestFirst()
    {
        var since = _now.AddHours(-6);
        var opened = Alert("error-rate", "checkout-api", AlertSeverity.Warning, hoursAgo: 1);
        var before = Alert("db-log-full", "microsoft.sql_server x", AlertSeverity.Critical, hoursAgo: 30);
        var resolved = Alert("error-rate", "orders-db", AlertSeverity.Critical, hoursAgo: 8) with
        {
            ResolvedAt = _now.AddHours(-4),
        };
        var advice = Alert("db-vlf-count", "microsoft.sql_server x", AlertSeverity.Advice, hoursAgo: 2);

        var changes = HeadlineChanges.Since(
            [opened, before, resolved, advice],
            [new QuietThing("host", "batch-host", _now.AddHours(-2)), new QuietThing("host", "old", _now.AddDays(-3))],
            since,
            _now);

        Assert.Equal(["opened", "quiet", "resolved"], changes.Select(change => change.Kind));
        Assert.Equal("checkout-api", changes[0].Thing);
        Assert.Equal("batch-host", changes[1].Thing);
        Assert.Equal(_now.AddHours(-4), changes[2].At);
    }

    [Fact]
    public void Coming_FillingDiskAndExpiringCertificate_AreNearestFirstWithoutWhatIsAlreadyAlerted()
    {
        var check = new CheckHealth(
            Guid.NewGuid(),
            "production",
            "shop.example.com",
            "http",
            "https://shop.example.com",
            UptimeState.Up,
            null,
            null,
            _now.AddDays(9));
        var alerted = Alert("disk-filling", "app-02", AlertSeverity.Warning, hoursAgo: 1) with
        {
            Subject = new AlertSubject(AlertBlockKind.Host, "app-02", "/"),
        };

        var coming = HeadlineComing.Of(
            [
                new HomeDiskResponse("sql-prod-01", "D:", 0.7, 6.2),
                new HomeDiskResponse("app-02", "/", 0.9, 2),
                new HomeDiskResponse("web-01", "/", 0.4, 90),
            ],
            [check],
            [alerted],
            _now,
            6);

        Assert.Equal(["disk", "certificate"], coming.Select(item => item.Kind));
        Assert.Equal(("Disk D: on sql-prod-01", "full in about 6 days at this pace"), (coming[0].Title, coming[0].Detail));
        Assert.Equal(("Certificate of shop.example.com", "expires in 9 days"), (coming[1].Title, coming[1].Detail));
    }

    [Fact]
    public void Coming_AnAlertOnAnotherDiskOrRule_HidesNothingComing()
    {
        var check = new CheckHealth(
            Guid.NewGuid(),
            "production",
            "shop.example.com",
            "http",
            "https://shop.example.com",
            UptimeState.Down,
            null,
            null,
            _now.AddDays(5));
        var rootFull = Alert("disk-space", "db1", AlertSeverity.Warning, hoursAgo: 1) with
        {
            Subject = new AlertSubject(AlertBlockKind.Host, "db1", "/"),
        };
        var lostTelemetry = Alert("agent-telemetry", "db1", AlertSeverity.Warning, hoursAgo: 1) with
        {
            Subject = new AlertSubject(AlertBlockKind.Host, "db1"),
        };
        var down = Alert("check-down", "shop.example.com", AlertSeverity.Critical, hoursAgo: 1) with
        {
            Subject = AlertSubject.Check("shop.example.com"),
        };

        var coming = HeadlineComing.Of(
            [new HomeDiskResponse("db1", "/", 0.97, 1), new HomeDiskResponse("db1", "/data", 0.8, 2)],
            [check],
            [rootFull, lostTelemetry, down],
            _now,
            6);

        Assert.Equal(["Disk /data on db1", "Certificate of shop.example.com"], coming.Select(item => item.Title));
    }

    [Fact]
    public void Coming_ACertificateAlert_HidesItsCertificate()
    {
        var check = new CheckHealth(
            Guid.NewGuid(),
            "production",
            "shop.example.com",
            "http",
            "https://shop.example.com",
            UptimeState.Up,
            null,
            null,
            _now.AddDays(5));
        var expiring = Alert("certificate-expiry", "shop.example.com", AlertSeverity.Warning, hoursAgo: 1) with
        {
            Subject = AlertSubject.Check("shop.example.com"),
        };

        Assert.Empty(HeadlineComing.Of([], [check], [expiring], _now, 6));
    }

    [Fact]
    public void Coming_MoreThanTheMost_KeepsTheNearest()
    {
        var disks = Enumerable.Range(1, 5).Select(day => new HomeDiskResponse($"h{day}", "/", 0.5, day)).ToList();

        var coming = HeadlineComing.Of(disks, [], [], _now, 2);

        Assert.Equal(["h1", "h2"], coming.Select(item => item.Name));
    }

    private static AlertState Alert(string rule, string block, AlertSeverity severity, double hoursAgo)
    {
        var kind = block.StartsWith("microsoft.sql_server", StringComparison.Ordinal)
            ? AlertBlockKind.Database
            : rule.StartsWith("disk", StringComparison.Ordinal) ? AlertBlockKind.Host : AlertBlockKind.Service;

        return new AlertState(
            Guid.NewGuid(),
            rule,
            "production",
            new AlertSubject(kind, block),
            severity,
            1,
            1,
            1,
            TimeSpan.FromMinutes(5),
            _now.AddHours(-hoursAgo),
            _now,
            null);
    }

    private static IncidentState Incident(Guid id, string? by) =>
        new(id, 1, "production", _now.AddHours(-5), null, [], "Incident", by is null ? null : _now.AddHours(-1), by);

    private static HeadlineProblem Problem(AlertSeverity level, string? by) =>
        new(null, Alert("error-rate", "x", level, 1), [], [], by, by is null ? null : _now);
}
