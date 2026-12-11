using Veyra.Alerting.Alerts;
using Veyra.Alerting.Digest;
using Veyra.Alerting.Issues;
using Veyra.Alerting.NPlusOne;
using Veyra.Core.Alerts;
using Veyra.Core.Jobs;
using Veyra.Core.Metrics.Health;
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
        Assert.Contains("production: 2 alerts raised (1 critical), 1 resolved.", digest.Body, StringComparison.Ordinal);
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
    public void Compose_Speed_NamesTheSlowestServicesWithTheWeekBefore_AndTheNPlusOnes()
    {
        var digest = DigestText.Compose(Busy(), _veyra, TimeZoneInfo.Utc);

        Assert.Contains("\nSpeed\nSlowest services by p95:\n", digest.Body, StringComparison.Ordinal);
        Assert.Contains(
            "- orders-api (production): 1.8 s, 1.2 s the week before, 120,000 requests: "
                + "https://veyra.example.com/metrics/services/orders-api?from=2026-11-23T08%3A00%3A00.000Z"
                + "&to=2026-11-30T08%3A00%3A00.000Z",
            digest.Body,
            StringComparison.Ordinal);
        Assert.Contains("- catalog-api (production): 840 ms, 3,000 requests:", digest.Body, StringComparison.Ordinal);
        Assert.Contains("1 N+1 began or came back:\n", digest.Body, StringComparison.Ordinal);
        Assert.Contains(
            "- shop-api GET /cart (production): SELECT cart ran 40 times in one request.",
            digest.Body,
            StringComparison.Ordinal);
    }

    [Fact]
    public void Compose_HostsAndDatabases_NamesTheDisksFillingAndTheOldBackups()
    {
        var digest = DigestText.Compose(Busy(), _veyra, TimeZoneInfo.Utc);

        Assert.Contains("\nHosts and databases\n", digest.Body, StringComparison.Ordinal);
        Assert.Contains("- web-01 /data: 81% full, full in 23 days.", digest.Body, StringComparison.Ordinal);
        Assert.Contains("- db-01 /: 92% full.", digest.Body, StringComparison.Ordinal);
        Assert.Contains("- sql-01 orders: last full backup 9 days ago.", digest.Body, StringComparison.Ordinal);
    }

    [Fact]
    public void Compose_Speed_NamesEachSlowServicesSlowestRouteWithItsPage()
    {
        var digest = DigestText.Compose(Busy(), _veyra, TimeZoneInfo.Utc);

        Assert.Contains(
            "  slowest route GET /orders/{id}: 2.4 s, 3,200 requests: "
                + "https://veyra.example.com/services/orders-api/routes/GET%20%2Forders%2F%7Bid%7D"
                + "?from=2026-11-23T08%3A00%3A00.000Z&to=2026-11-30T08%3A00%3A00.000Z\n",
            digest.Body,
            StringComparison.Ordinal);
        Assert.True(
            digest.Body.IndexOf("- orders-api", StringComparison.Ordinal)
                < digest.Body.IndexOf("slowest route", StringComparison.Ordinal));
    }

    [Fact]
    public void Compose_HostsAndDatabases_NamesWhatEachServerWaitedOnMost()
    {
        var digest = DigestText.Compose(Busy(), _veyra, TimeZoneInfo.Utc);

        Assert.Contains("Waited on most:\n", digest.Body, StringComparison.Ordinal);
        Assert.Contains(
            "- sql-01 (production): 12 h in all, mostly Waiting for a lock (LCK_M_X) 8 h, "
                + "Reading data pages from disk (PAGEIOLATCH_SH) 30 min: "
                + "https://veyra.example.com/databases/microsoft.sql_server/sql-01/waits"
                + "?from=2026-11-23T08%3A00%3A00.000Z&to=2026-11-30T08%3A00%3A00.000Z\n",
            digest.Body,
            StringComparison.Ordinal);
    }

    [Fact]
    public void Compose_Jobs_NamesTheLateSqlAgentJobsWithTheirServersJobs()
    {
        var digest = DigestText.Compose(Busy(), _veyra, TimeZoneInfo.Utc);

        Assert.Contains("1 SQL Agent job ran late, 15 minutes or more past its schedule:\n", digest.Body, StringComparison.Ordinal);
        Assert.Contains(
            // Its server's Jobs shows them as they stand now: it takes no time range.
            "- Nightly ETL on sql-01 (production): https://veyra.example.com/databases/microsoft.sql_server/sql-01/jobs\n",
            digest.Body,
            StringComparison.Ordinal);
    }

    [Fact]
    public void Compose_ManyLateJobs_NamesTenAndCountsTheRest()
    {
        var server = TelemetryBlock.Database("microsoft.sql_server", "sql-01");
        var late = Enumerable.Range(1, 12)
            .Select(number => new LateAgentJob(server, "production", $"job-{number:00}"))
            .ToList();

        var digest = DigestText.Compose(Busy() with { LateJobs = late }, _veyra, TimeZoneInfo.Utc);

        Assert.Contains("12 SQL Agent jobs ran late, 15 minutes or more past their schedule:\n", digest.Body, StringComparison.Ordinal);
        Assert.Contains("- job-10 on sql-01", digest.Body, StringComparison.Ordinal);
        Assert.DoesNotContain("- job-11", digest.Body, StringComparison.Ordinal);
        Assert.Contains("2 more SQL Agent jobs ran late.\n", digest.Body, StringComparison.Ordinal);
    }

    [Fact]
    public void Compose_ServerNameWithASpaceOrBackslash_KeepsItsLinkWhole()
    {
        // A named instance, HOST\INSTANCE, and a space must stay escaped, or the link breaks.
        var server = TelemetryBlock.Database("microsoft.sql_server", "SQL 01\\SALES");
        var facts = Busy() with { LateJobs = [new LateAgentJob(server, null, "Nightly ETL")] };

        var digest = DigestText.Compose(facts, _veyra, TimeZoneInfo.Utc);

        Assert.Contains(
            "https://veyra.example.com/databases/microsoft.sql_server/SQL%2001%5CSALES/jobs\n",
            digest.Body,
            StringComparison.Ordinal);
    }

    [Fact]
    public void Compose_LateJobsInAWeekWithoutRuns_StillNamesThem()
    {
        var digest = DigestText.Compose(Busy() with { Jobs = [] }, _veyra, TimeZoneInfo.Utc);

        Assert.Contains("No job ran.", digest.Body, StringComparison.Ordinal);
        Assert.Contains("- Nightly ETL on sql-01 (production):", digest.Body, StringComparison.Ordinal);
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
        var facts = new DigestFacts(
            _week,
            [],
            [],
            [],
            null,
            new NewAndRegressedIssues(0, 0, []),
            new DigestSpeed([], new NPlusOneWeek(0, [])),
            new DigestInfrastructure([], []));

        var digest = DigestText.Compose(facts, _veyra, TimeZoneInfo.Utc);

        Assert.Equal("Weekly digest, 23 Nov to 30 Nov 2026: a quiet week", digest.Subject);
        Assert.Contains("No alert was raised, and none is open.", digest.Body, StringComparison.Ordinal);
        Assert.Contains("No job ran.", digest.Body, StringComparison.Ordinal);
        Assert.Contains("No new issue, and none came back.", digest.Body, StringComparison.Ordinal);
        Assert.Contains("No service answered requests, and no N+1 began.", digest.Body, StringComparison.Ordinal);
        Assert.Contains(
            "Every disk has room, and every database has a full backup from the last day.",
            digest.Body,
            StringComparison.Ordinal);
        Assert.DoesNotContain("Veyra itself", digest.Body, StringComparison.Ordinal);
    }

    [Fact]
    public void Compose_BlockSwitchedOff_LeavesItOut()
    {
        var digest = DigestText.Compose(
            Busy() with { Jobs = null, LateJobs = null, Issues = null, Speed = null, Infrastructure = null },
            _veyra,
            TimeZoneInfo.Utc);

        Assert.DoesNotContain("Job runs", digest.Body, StringComparison.Ordinal);
        Assert.DoesNotContain("Issues", digest.Body, StringComparison.Ordinal);
        Assert.DoesNotContain("Speed", digest.Body, StringComparison.Ordinal);
        Assert.DoesNotContain("Hosts and databases", digest.Body, StringComparison.Ordinal);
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
        Severity: AlertSeverity.Critical,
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
            ]),
        new DigestSpeed(
            [
                new DigestServiceSpeed("orders-api", "production", 1_800, 1_200, 120_000)
                {
                    SlowestRoute = new DigestRoute("GET", "/orders/{id}", 2_400, 3_200),
                },
                new DigestServiceSpeed("catalog-api", "production", 840, null, 3_000),
            ],
            new NPlusOneWeek(
                1,
                [
                    new NPlusOneFinding(
                        "production",
                        "shop-api",
                        "GET",
                        "/cart",
                        "SELECT cart",
                        _week.From.AddDays(2),
                        _week.To.AddHours(-1),
                        40,
                        38,
                        12,
                        null,
                        null),
                ])),
        new DigestInfrastructure(
            [
                new DiskHealth("web-01", "production", "/data", 81, 100, 0.81, 23),
                new DiskHealth("db-01", "production", "/", 92, 100, 0.92, null),
            ],
            [new DigestBackup("sql-01", "production", "orders", 9 * 86_400)])
        {
            Waits =
            [
                new DatabaseWaits(
                    TelemetryBlock.Database("microsoft.sql_server", "sql-01"),
                    "production",
                    12 * 3_600,
                    [
                        new WaitTotal("LCK_M_X", "Waiting for a lock", 8 * 3_600),
                        new WaitTotal("PAGEIOLATCH_SH", "Reading data pages from disk", 1_800),
                    ]),
            ],
        })
    {
        LateJobs = [new LateAgentJob(TelemetryBlock.Database("microsoft.sql_server", "sql-01"), "production", "Nightly ETL")],
    };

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
