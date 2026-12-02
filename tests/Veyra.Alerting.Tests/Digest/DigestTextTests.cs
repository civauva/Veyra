using Veyra.Alerting.Alerts;
using Veyra.Alerting.Digest;
using Veyra.Alerting.Issues;
using Veyra.Core.Alerts;
using Veyra.Core.Jobs;
using Veyra.Core.Telemetry;

namespace Veyra.Alerting.Tests.Digest;

/// <summary>The weekly digest's words, from what Veyra counted over the week (VEY-101, ADR 0037).</summary>
public class DigestTextTests
{
    private static readonly DigestWeek _week = new(
        new DateTimeOffset(2026, 11, 23, 8, 0, 0, TimeSpan.Zero),
        new DateTimeOffset(2026, 11, 30, 8, 0, 0, TimeSpan.Zero));

    private static readonly Uri _veyra = new("https://veyra.example.com/");

    [Fact]
    public void Compose_BusyWeek_CountsAlertsPerEnvironment_AndNamesTheLongestOpen()
    {
        var digest = DigestText.Compose(Busy(), _veyra, TimeZoneInfo.Utc);

        Assert.Equal(
            "Weekly digest, 23 Nov to 30 Nov 2026: 3 alerts raised, 2 new issues, 1 job failing",
            digest.Subject);
        Assert.Contains("production: 2 alerts raised (1 warning), 1 resolved.", digest.Body, StringComparison.Ordinal);
        Assert.Contains("staging: 1 alert raised, 2 resolved.", digest.Body, StringComparison.Ordinal);
        Assert.Contains(
            "- orders logs 6.2% errors (production), open since Tue 24 Nov 10:00, 6 days: "
                + $"https://veyra.example.com/alerts/{_open.Id}",
            digest.Body,
            StringComparison.Ordinal);
        Assert.Contains(
            "Every alert of the week: https://veyra.example.com/alerts?from=2026-11-23T08%3A00%3A00.000Z"
                + "&to=2026-11-30T08%3A00%3A00.000Z",
            digest.Body,
            StringComparison.Ordinal);
    }

    [Fact]
    public void Compose_Jobs_PutTheFailingFirst_AndSumUpTheRest()
    {
        var digest = DigestText.Compose(Busy(), _veyra, TimeZoneInfo.Utc);

        Assert.Contains(
            "nightly-import on sql-01 (production): 5 of 7 runs succeeded (71%), 2 failed: "
                + $"https://veyra.example.com/jobs/{JobIds.Encode(Job("nightly-import", 7, 2).Job)}"
                + "?from=2026-11-23T08%3A00%3A00.000Z&to=2026-11-30T08%3A00%3A00.000Z",
            digest.Body,
            StringComparison.Ordinal);
        Assert.Contains("1 more job: every run succeeded.", digest.Body, StringComparison.Ordinal);
        Assert.True(
            digest.Body.IndexOf("nightly-import", StringComparison.Ordinal)
                < digest.Body.IndexOf("1 more job", StringComparison.Ordinal));
    }

    [Fact]
    public void Compose_Issues_CountTheNewAndTheReturned_AndNameTheBusiestWithTheirPages()
    {
        var digest = DigestText.Compose(Busy(), _veyra, TimeZoneInfo.Utc);

        Assert.Contains(
            "\nIssues\n2 new issues; 1 issue came back after it was resolved.\n",
            digest.Body,
            StringComparison.Ordinal);
        Assert.Contains(
            "- TimeoutException in orders, at Checkout.Pay (production), new, 120 errors: "
                + "https://veyra.example.com/issues/42",
            digest.Body,
            StringComparison.Ordinal);
        Assert.Contains(
            "- InvalidOperationException in billing (production), came back, 1 error: https://veyra.example.com/issues/7",
            digest.Body,
            StringComparison.Ordinal);
        Assert.Contains(
            "Every issue of the week: https://veyra.example.com/issues?from=2026-11-23T08%3A00%3A00.000Z"
                + "&to=2026-11-30T08%3A00%3A00.000Z",
            digest.Body,
            StringComparison.Ordinal);
    }

    [Fact]
    public void Compose_ManyIssues_NamesTheBusiestAndCountsTheRest()
    {
        var many = Enumerable.Range(1, 8).Select(id => Item(id, "System.TimeoutException", "orders", null, 9 - id)).ToList();

        var digest = DigestText.Compose(Busy() with { Issues = new(8, 0, many) }, _veyra, TimeZoneInfo.Utc);

        Assert.Contains("https://veyra.example.com/issues/5", digest.Body, StringComparison.Ordinal);
        Assert.DoesNotContain("https://veyra.example.com/issues/6", digest.Body, StringComparison.Ordinal);
        Assert.Contains("3 more issues began or came back.", digest.Body, StringComparison.Ordinal);
    }

    [Fact]
    public void Compose_Usage_SaysWhatVeyraKeepsAndReceived()
    {
        var digest = DigestText.Compose(Busy(), _veyra, TimeZoneInfo.Utc);

        Assert.Contains("Logs use 2.1 GB of 10 GB.", digest.Body, StringComparison.Ordinal);
        Assert.Contains(
            "Received over the week: 1.2 million log records, 3,400 spans, 20 million metric points.",
            digest.Body,
            StringComparison.Ordinal);
    }

    [Fact]
    public void Compose_QuietWeek_SaysSo()
    {
        var facts = new DigestFacts(_week, [], [], [], null, new NewAndRegressedIssues(0, 0, []));

        var digest = DigestText.Compose(facts, _veyra, TimeZoneInfo.Utc);

        Assert.Equal("Weekly digest, 23 Nov to 30 Nov 2026: a quiet week", digest.Subject);
        Assert.Contains("No alert was raised, and none is open.", digest.Body, StringComparison.Ordinal);
        Assert.Contains("No job ran.", digest.Body, StringComparison.Ordinal);
        Assert.Contains("No new issue, and none came back.", digest.Body, StringComparison.Ordinal);
        Assert.DoesNotContain("Veyra itself", digest.Body, StringComparison.Ordinal);
    }

    [Fact]
    public void Compose_BlockSwitchedOff_LeavesItOut()
    {
        var digest = DigestText.Compose(Busy() with { Jobs = null, Issues = null }, _veyra, TimeZoneInfo.Utc);

        Assert.DoesNotContain("Job runs", digest.Body, StringComparison.Ordinal);
        Assert.DoesNotContain("Issues", digest.Body, StringComparison.Ordinal);
        Assert.Equal("Weekly digest, 23 Nov to 30 Nov 2026: 3 alerts raised", digest.Subject);
    }

    [Fact]
    public void Compose_WithoutVeyrasAddress_HasNoLinks_AndSaysHowToGetThem()
    {
        var digest = DigestText.Compose(Busy(), null, TimeZoneInfo.Utc);

        Assert.DoesNotContain("https://", digest.Body, StringComparison.Ordinal);
        Assert.Contains(
            "Set Veyra's address on Settings, under Notifications and email, to get links.",
            digest.Body,
            StringComparison.Ordinal);
    }

    private static readonly AlertState _open = new(
        Id: Guid.CreateVersion7(),
        Rule: AlertRules.ErrorRate,
        Environment: "production",
        Subject: new AlertSubject(AlertBlockKind.Service, "orders"),
        Severity: AlertSeverity.Warning,
        Value: 0.062,
        Peak: 0.08,
        Threshold: 0.05,
        Window: TimeSpan.FromMinutes(5),
        OpenedAt: new DateTimeOffset(2026, 11, 24, 10, 0, 0, TimeSpan.Zero),
        UpdatedAt: new DateTimeOffset(2026, 11, 30, 7, 0, 0, TimeSpan.Zero),
        ResolvedAt: null);

    private static DigestFacts Busy() => new(
        _week,
        [new DigestAlertCount("production", 2, 1, 1), new DigestAlertCount("staging", 1, 0, 2)],
        [_open],
        [
            Job("backup-all", runs: 7, failed: 0),
            Job("nightly-import", runs: 7, failed: 2),
        ],
        new DigestUsage(2_254_857_830, 10L << 30, 1_200_000, 3_400, 20_000_000),
        new NewAndRegressedIssues(
            2,
            1,
            [
                Item(42, "System.TimeoutException", "orders", "Checkout.Pay", 120),
                Item(7, "System.InvalidOperationException", "billing", null, 1, regressed: true),
            ]));

    private static IssueListItem Item(long id, string type, string service, string? function, long errors, bool regressed = false) => new(
        new Issue(
            id,
            "production",
            new string('a', 32),
            service,
            type,
            function,
            "The operation timed out.",
            regressed ? _week.From.AddDays(-30) : _week.From.AddDays(2),
            _week.To.AddHours(-1),
            null,
            null,
            errors,
            IssueState.Open,
            null,
            null,
            null,
            regressed ? _week.From.AddDays(3) : null,
            null),
        errors,
        1,
        [],
        false);

    private static JobSummary Job(string name, int runs, int failed) => new(
        new JobKey(
            JobSource.SqlAgent,
            "production",
            TelemetryBlock.Database("microsoft.sql_server", "sql-01"),
            name),
        runs,
        runs - failed,
        failed,
        new JobDuration(_week.To.AddHours(-2), 30, JobRunStatus.Succeeded),
        [],
        30,
        30,
        40,
        null);
}
