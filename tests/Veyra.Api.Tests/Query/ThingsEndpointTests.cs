using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Veyra.Alerting.Alerts;
using Veyra.Core.Advice;
using Veyra.Core.Alerts;
using Veyra.Core.Jobs;
using Veyra.Core.Metrics;
using Veyra.Core.Telemetry;
using Veyra.Core.Traces;
using Veyra.Testing;

namespace Veyra.Api.Tests.Query;

/// <summary>
/// Things (ADR 0058): a thing's row and strip of areas, the menu's counts per kind, and the states of the pins, each
/// within what the person sees.
/// </summary>
[Collection(PostgresGroup.Name)]
public class ThingsEndpointTests(PostgresFixture postgres)
{
    private const string _password = "a long enough secret";

    private const string _sqlServer = "microsoft.sql_server SQL-01";

    [Fact]
    public async Task Summary_ServiceWithACritical_IsCriticalWithRoutesFirstAfterNow()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);

        var summary = await GetAsync(admin, "/api/v1/things/service/summary?name=checkout&environment=production");

        Assert.Equal(
            ("service", "checkout", "production", "Critical", 1, 0),
            (
                summary.GetProperty("kind").GetString(),
                summary.GetProperty("name").GetString(),
                summary.GetProperty("environment").GetString(),
                summary.GetProperty("health").GetString(),
                summary.GetProperty("criticals").GetInt32(),
                summary.GetProperty("warnings").GetInt32()));
        Assert.Equal(
            ["now:Critical:1", "routes:Critical:1", "runtime:Ok:0", "dependencies:Ok:0", "logs:Ok:0", "checks:Ok:0"],
            Areas(summary));
    }

    [Fact]
    public async Task Summary_SqlServer_RanksItsAreasWorstFirst()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);

        var summary = await GetAsync(
            admin,
            $"/api/v1/things/database/summary?name={Uri.EscapeDataString(_sqlServer)}&environment=production");

        Assert.Equal(("Critical", 1, 1), (
            summary.GetProperty("health").GetString(),
            summary.GetProperty("criticals").GetInt32(),
            summary.GetProperty("warnings").GetInt32()));
        Assert.Equal(
            [
                "now:Critical:2", "backups:Critical:1", "storage:Warning:1", "live:Ok:0", "queries:Ok:0",
                "waits:Ok:0", "blocking:Ok:0", "jobs:Ok:0", "events:Ok:0", "server:Ok:0",
            ],
            Areas(summary));
    }

    [Fact]
    public async Task Summary_SqlServerWithFindings_ShowsItsAdviceAfterTheWorseAreas()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);
        await factory.Services.GetRequiredService<IFindingWriter>().ReplaceAsync(
            new FindingSet(
                FindingSources.SqlServer,
                "production",
                AlertBlockKind.Database,
                _sqlServer,
                DateTimeOffset.UtcNow,
                [
                    new FoundFinding("cpu", null, "CPU", "Why.", "Fix.", null, AlertSeverity.Warning, null, "/x"),
                    new FoundFinding("tempdb", null, "tempdb", "Why.", "Fix.", null, AlertSeverity.Advice, null, "/x"),
                ]),
            CancellationToken.None);

        var summary = await GetAsync(
            admin,
            $"/api/v1/things/database/summary?name={Uri.EscapeDataString(_sqlServer)}&environment=production");

        Assert.Equal(
            [
                "now:Critical:2", "backups:Critical:1", "storage:Warning:1", "advice:Advice:2", "live:Ok:0",
                "queries:Ok:0", "waits:Ok:0", "blocking:Ok:0", "jobs:Ok:0", "events:Ok:0", "server:Ok:0",
            ],
            Areas(summary));
        Assert.Equal("Critical", summary.GetProperty("health").GetString());
    }

    [Fact]
    public async Task Summary_HealthyHost_IsOkAndOnlyHostAreas()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);

        var summary = await GetAsync(admin, "/api/v1/things/host/summary?name=web-02");

        Assert.Equal("Ok", summary.GetProperty("health").GetString());
        Assert.Equal(JsonValueKind.Null, summary.GetProperty("environment").ValueKind);
        Assert.Equal(
            ["now:Ok:0", "resources:Ok:0", "programs:Ok:0", "containers:Ok:0", "dependencies:Ok:0", "checks:Ok:0"],
            Areas(summary));
    }

    [Fact]
    public async Task List_Container_IsNamedWithItsHostAndItsSummaryReadsByThatName()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);

        var list = await GetAsync(admin, "/api/v1/things?kind=container");
        var container = Assert.Single(list.GetProperty("items").EnumerateArray());
        var summary = await GetAsync(admin, "/api/v1/things/container/summary?name=web-01%2Fshop-api");

        Assert.Equal("container::web-01/shop-api", container.GetProperty("id").GetString());
        Assert.Equal("shop-api", container.GetProperty("label").GetString());
        Assert.Equal("web-01/shop-api", summary.GetProperty("name").GetString());
        Assert.Equal(["now:Ok:0"], Areas(summary));
    }

    [Fact]
    public async Task Summary_JobAndCheckByTheirPagesIds_HaveTheirOwnAreas()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);
        var job = await JobIdAsync(admin);
        var check = await CheckIdAsync(admin);

        var jobSummary = await GetAsync(admin, $"/api/v1/things/job/summary?name={job}&environment=production");
        var checkSummary = await GetAsync(admin, $"/api/v1/things/check/summary?name={check}");

        Assert.Equal(["now:Ok:0", "runs:Ok:0"], Areas(jobSummary));
        Assert.Equal("production", jobSummary.GetProperty("environment").GetString());
        Assert.Equal(["now:Ok:0", "outages:Ok:0", "runs:Ok:0"], Areas(checkSummary));
        Assert.Equal("production", checkSummary.GetProperty("environment").GetString());
    }

    [Theory]
    [InlineData("/api/v1/things/printer/summary?name=hp", HttpStatusCode.NotFound)]
    [InlineData("/api/v1/things/service/summary", HttpStatusCode.BadRequest)]
    [InlineData("/api/v1/things/service/summary?name=%20", HttpStatusCode.BadRequest)]
    [InlineData("/api/v1/things/job/summary?name=not-a-job", HttpStatusCode.NotFound)]
    [InlineData("/api/v1/things/check/summary?name=not-a-check", HttpStatusCode.NotFound)]
    [InlineData("/api/v1/things/check/summary?name=0199f2d4-0000-7000-8000-000000000001", HttpStatusCode.NotFound)]
    public async Task Summary_UnknownKindMissingNameOrNoSuchJobOrCheck_IsRefused(string url, HttpStatusCode status)
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var response = await admin.GetAsync(new Uri(url, UriKind.Relative));

        Assert.Equal(status, response.StatusCode);
    }

    [Fact]
    public async Task Summary_PersonWhoSeesSomeBlocks_FindsTheirsAndNotOthersOrOtherEnvironments()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);
        var team = await TeamAsync(admin, ["production"], ["service:production:checkout"], databases: false);
        using var member = await PersonAsync(factory, admin, team);

        using var theirs = await member.GetAsync(Url("service", "checkout", "production"));
        using var other = await member.GetAsync(Url("service", "billing", "production"));
        using var staging = await member.GetAsync(Url("service", "checkout", "staging"));
        using var database = await member.GetAsync(Url("database", _sqlServer, "production"));

        Assert.Equal(HttpStatusCode.OK, theirs.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, other.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, staging.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, database.StatusCode);
    }

    [Fact]
    public async Task Counts_Admin_EqualTheListsTotals()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);
        await CheckIdAsync(admin);

        var counts = await GetAsync(admin, "/api/v1/things/counts");
        var hosts = await GetAsync(admin, "/api/v1/resources/hosts");

        Assert.Equal(
            (await GetAsync(admin, "/api/v1/resources/services")).GetProperty("total").GetInt32(),
            counts.GetProperty("services").GetInt32());
        Assert.Equal(
            (await GetAsync(admin, "/api/v1/resources/databases")).GetProperty("total").GetInt32(),
            counts.GetProperty("databases").GetInt32());
        Assert.Equal(hosts.GetProperty("header").GetProperty("known").GetInt32(), counts.GetProperty("hosts").GetInt32());
        Assert.Equal(
            hosts.GetProperty("header").GetProperty("containers").GetInt32(),
            counts.GetProperty("containers").GetInt32());
        Assert.Equal(
            (await GetAsync(admin, "/api/v1/jobs")).GetProperty("items").GetArrayLength(),
            counts.GetProperty("jobs").GetInt32());
        Assert.Equal(
            (await GetAsync(admin, "/api/v1/uptime/checks")).GetProperty("checks").GetArrayLength(),
            counts.GetProperty("checks").GetInt32());
        Assert.Equal((2, 2, 2, 1, 2, 1), (
            counts.GetProperty("services").GetInt32(),
            counts.GetProperty("databases").GetInt32(),
            counts.GetProperty("hosts").GetInt32(),
            counts.GetProperty("containers").GetInt32(),
            counts.GetProperty("jobs").GetInt32(),
            counts.GetProperty("checks").GetInt32()));
    }

    [Fact]
    public async Task Counts_PersonWhoSeesSomeBlocksAndNotEveryArea_CountsTheirsAndNullForTheRest()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);
        var team = await TeamAsync(
            admin,
            ["production"],
            ["service:production:checkout", "host:production:web-01"],
            databases: false);
        using var member = await PersonAsync(factory, admin, team);

        var counts = await GetAsync(member, "/api/v1/things/counts?environment=production");
        using var staging = await member.GetAsync(new Uri("/api/v1/things/counts?environment=staging", UriKind.Relative));

        Assert.Equal(1, counts.GetProperty("services").GetInt32());
        Assert.Equal(1, counts.GetProperty("hosts").GetInt32());
        Assert.Equal(1, counts.GetProperty("jobs").GetInt32());
        Assert.Equal(JsonValueKind.Null, counts.GetProperty("databases").ValueKind);
        Assert.Equal(JsonValueKind.Null, counts.GetProperty("checks").ValueKind);
        Assert.Equal(HttpStatusCode.NotFound, staging.StatusCode);
    }

    [Fact]
    public async Task States_Pins_InTheOrderAskedLeavingOutWhatIsNotSeen()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);
        var job = await JobIdAsync(admin);
        var check = await CheckIdAsync(admin);
        var team = await TeamAsync(admin, ["production"], ["service:production:checkout"], databases: true);
        using var member = await PersonAsync(factory, admin, team);
        string[] ids =
        [
            $"database:production:{_sqlServer}",
            "host::web-02",
            "service:production:checkout",
            $"job:production:{job}",
            $"check:production:{check}",
            "service:production:billing",
        ];
        var url = "/api/v1/things/states?" + string.Join('&', ids.Select(id => $"id={Uri.EscapeDataString(id)}"));

        var states = await GetAsync(admin, url);
        var theirs = await GetAsync(member, url);

        Assert.Equal(
            [
                $"database:production:{_sqlServer}=Critical",
                "host::web-02=Ok",
                "service:production:checkout=Critical",
                $"job:production:{job}=Ok",
                $"check:production:{check}=Ok",
                "service:production:billing=Ok",
            ],
            States(states));
        // The job runs in checkout, which they see; the check's area is not theirs.
        Assert.Equal(["service:production:checkout=Critical", $"job:production:{job}=Ok"], States(theirs));
    }

    [Theory]
    [InlineData("id=printer:production:hp")]
    [InlineData("id=service:production:")]
    [InlineData("id=job:production:not-a-job")]
    [InlineData("id=check:production:not-a-guid")]
    [InlineData("")]
    public async Task States_MalformedOrNoIds_AreBadRequests(string query)
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var response = await admin.GetAsync(new Uri($"/api/v1/things/states?{query}", UriKind.Relative));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task States_MoreThanTwenty_IsABadRequest()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var query = string.Join('&', Enumerable.Range(0, 21).Select(index => $"id=service:production:s{index}"));

        using var response = await admin.GetAsync(new Uri($"/api/v1/things/states?{query}", UriKind.Relative));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task List_Admin_EveryThingWorstFirstAsManyAsTheCounts()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);
        await CheckIdAsync(admin);

        var list = await GetAsync(admin, "/api/v1/things");
        var counts = await GetAsync(admin, "/api/v1/things/counts");
        var items = list.GetProperty("items").EnumerateArray().ToList();
        var server = items.Single(item => item.GetProperty("kind").GetString() == "database"
            && item.GetProperty("label").GetString() == "SQL-01");

        Assert.Equal(10, list.GetProperty("total").GetInt32());
        Assert.Equal(10, items.Count);
        Assert.Equal(
            ["checkout:Critical", "SQL-01:Critical"],
            items.Take(2).Select(item => $"{item.GetProperty("label").GetString()}:{item.GetProperty("health").GetString()}"));
        Assert.All(items.Skip(2), item => Assert.Equal("Ok", item.GetProperty("health").GetString()));
        Assert.Equal(counts.GetRawText(), list.GetProperty("counts").GetRawText());
        Assert.Equal(
            ($"database::{_sqlServer}", 1, 1, "db-backup-age"),
            (
                server.GetProperty("id").GetString(),
                server.GetProperty("criticals").GetInt32(),
                server.GetProperty("warnings").GetInt32(),
                server.GetProperty("rule").GetString()));
    }

    [Fact]
    public async Task List_KindHealthAndSearch_AreFilteredOnTheServerAndTheKindsCountedUnderTheRest()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);

        var criticals = await GetAsync(admin, "/api/v1/things?kind=service&kind=host&health=critical");
        var web = await GetAsync(admin, "/api/v1/things?search=WEB");

        Assert.Equal(["checkout"], Labels(criticals));
        Assert.Equal(
            (1, 1, 0, 0),
            (
                criticals.GetProperty("counts").GetProperty("services").GetInt32(),
                criticals.GetProperty("counts").GetProperty("databases").GetInt32(),
                criticals.GetProperty("counts").GetProperty("hosts").GetInt32(),
                criticals.GetProperty("counts").GetProperty("containers").GetInt32()));
        Assert.Equal(["web-01", "web-02"], Labels(web));
    }

    [Fact]
    public async Task List_PersonWhoSeesSomeBlocksAndNotEveryArea_ListsTheirsAndCountsNullForTheRest()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);
        await CheckIdAsync(admin);
        var team = await TeamAsync(
            admin,
            ["production"],
            ["service:production:checkout", "host:production:web-01"],
            databases: false);
        using var member = await PersonAsync(factory, admin, team);

        var list = await GetAsync(member, "/api/v1/things?environment=production");

        Assert.Equal(["checkout", "import-checkout", "web-01"], Labels(list).Order(StringComparer.Ordinal));
        Assert.Equal(JsonValueKind.Null, list.GetProperty("counts").GetProperty("databases").ValueKind);
        Assert.Equal(JsonValueKind.Null, list.GetProperty("counts").GetProperty("checks").ValueKind);
    }

    [Fact]
    public async Task List_JobThatFailedLongerAgoThanTheList_StaysWhileItsAlertIsOpen()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow;

        // A nightly job failed eight hours ago, before the six hours the list reads runs of (ADR 0059).
        await factory.Services.GetRequiredService<ISpanWriter>().WriteAsync(
            [Job("checkout", now.AddHours(-8)) with { Status = SpanStatus.Error }],
            CancellationToken.None);
        await factory.Services.GetRequiredService<AlertStore>().InsertAsync(
            Alert(
                AlertRules.JobFailed,
                new AlertSubject(AlertBlockKind.Service, "checkout", "import-checkout"),
                AlertSeverity.Warning,
                now),
            CancellationToken.None);

        var list = await GetAsync(admin, "/api/v1/things?kind=job");

        var job = Assert.Single(list.GetProperty("items").EnumerateArray());
        var id = JobIds.Encode(new JobKey(
            JobSource.Trace,
            "production",
            new TelemetryBlock(AlertBlockKind.Service, "checkout"),
            "import-checkout"));
        Assert.Equal(
            ($"job:production:{id}", "import-checkout", "Warning", "runs"),
            (
                job.GetProperty("id").GetString(),
                job.GetProperty("label").GetString(),
                job.GetProperty("health").GetString(),
                job.GetProperty("area").GetString()));
    }

    [Fact]
    public async Task Counts_JobThatFailedLongerAgoThanTheList_IsCountedAsItIsListed()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow;
        await SeedAsync(factory);

        // Beside the seeded jobs that ran minutes ago, a nightly one that failed eight hours ago, with its alert open.
        await factory.Services.GetRequiredService<ISpanWriter>().WriteAsync(
            [Job("checkout", now.AddHours(-8)) with
            {
                TraceId = "55555555555555555555555555555555",
                Status = SpanStatus.Error,
                Attributes = new Dictionary<string, string> { ["job.name"] = "nightly-checkout" },
            }],
            CancellationToken.None);
        await factory.Services.GetRequiredService<AlertStore>().InsertAsync(
            Alert(
                AlertRules.JobFailed,
                new AlertSubject(AlertBlockKind.Service, "checkout", "nightly-checkout"),
                AlertSeverity.Warning,
                now),
            CancellationToken.None);

        var list = await GetAsync(admin, "/api/v1/things?kind=job");
        var counts = await GetAsync(admin, "/api/v1/things/counts");

        Assert.Equal(3, list.GetProperty("total").GetInt32());
        Assert.Equal(3, counts.GetProperty("jobs").GetInt32());
        Assert.Equal(counts.GetRawText(), list.GetProperty("counts").GetRawText());
    }

    [Theory]
    [InlineData("kind=planet")]
    [InlineData("health=purple")]
    [InlineData("cursor=not-a-cursor")]
    [InlineData("limit=0")]
    public async Task List_ParameterItDoesNotKnow_IsABadRequest(string query)
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var response = await admin.GetAsync(new Uri($"/api/v1/things?{query}", UriKind.Relative));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    private static Uri Url(string kind, string name, string environment) => new(
        $"/api/v1/things/{kind}/summary?name={Uri.EscapeDataString(name)}&environment={environment}",
        UriKind.Relative);

    private static string[] Areas(JsonElement summary) =>
        [
            .. summary.GetProperty("areas").EnumerateArray().Select(area =>
                $"{area.GetProperty("area").GetString()}:{area.GetProperty("health").GetString()}:"
                + area.GetProperty("alerts").GetInt32()),
        ];

    private static string[] Labels(JsonElement list) =>
        [.. list.GetProperty("items").EnumerateArray().Select(item => item.GetProperty("label").GetString()!)];

    private static string[] States(JsonElement states) =>
        [
            .. states.EnumerateArray().Select(state =>
                $"{state.GetProperty("id").GetString()}={state.GetProperty("health").GetString()}"),
        ];

    private static async Task<JsonElement> GetAsync(HttpClient client, string url)
    {
        using var response = await client.GetAsync(new Uri(url, UriKind.Relative));
        Assert.True(response.IsSuccessStatusCode, $"{url} answered {response.StatusCode}.");

        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    // The ID of checkout's traced job, as the Jobs list gives it.
    private static async Task<string> JobIdAsync(HttpClient admin) =>
        (await GetAsync(admin, "/api/v1/jobs")).GetProperty("items").EnumerateArray()
            .Single(item => item.GetProperty("block").GetProperty("name").GetString() == "checkout")
            .GetProperty("id").GetString()!;

    // A check of production, added by the admin; its ID.
    private static async Task<string> CheckIdAsync(HttpClient admin)
    {
        using var created = await admin.PostAsJsonAsync(
            "/api/v1/uptime/checks",
            new
            {
                environment = "production",
                name = "Shop",
                kind = "http",
                target = "http://127.0.0.1:9/health",
                intervalSeconds = 3600,
            });
        created.EnsureSuccessStatusCode();

        return (await created.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;
    }

    // A team with the monitoring areas, the databases one or not, seeing these environments and blocks.
    private static async Task<string> TeamAsync(
        HttpClient admin,
        string[]? environments,
        string[]? blocks,
        bool databases)
    {
        var areas = new Dictionary<string, string>
        {
            ["overview"] = "view",
            ["metrics"] = "view",
            ["jobs"] = "view",
            ["alerts"] = "view",
        };

        if (databases)
        {
            areas["databases"] = "view";
        }

        using var team = await admin.PostAsJsonAsync(
            "/api/v1/teams",
            new
            {
                name = "Shop",
                areas,
                simpleOnly = false,
                showSqlText = true,
                showLogBodies = true,
                showRequestDetails = true,
                environments,
                blocks,
            });
        team.EnsureSuccessStatusCode();

        return (await team.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;
    }

    private static async Task<HttpClient> PersonAsync(VeyraApiFactory factory, HttpClient admin, string team)
    {
        using var user = await admin.PostAsJsonAsync(
            "/api/v1/users",
            new
            {
                email = "sanja@example.com",
                displayName = "Sanja",
                role = "Editor",
                password = _password,
                teams = new[] { team },
            });
        user.EnsureSuccessStatusCode();

        return await factory.CreateSignedInClientAsync("sanja@example.com", _password);
    }

    // Two services in production, each on its own host with its own SQL Server, and a traced job; a container on the
    // first host; a critical alert on checkout, a critical alert and a warning on the first SQL Server.
    private static async Task SeedAsync(VeyraApiFactory factory)
    {
        var now = DateTimeOffset.UtcNow;
        var alerts = factory.Services.GetRequiredService<AlertStore>();

        foreach (var service in new[] { "checkout", "billing" })
        {
            await factory.Services.GetRequiredService<IMetricWriter>().WriteAsync(
                [.. Metrics(service, now)],
                CancellationToken.None);
            await factory.Services.GetRequiredService<ISpanWriter>().WriteAsync(
                [Job(service, now.AddMinutes(-2))],
                CancellationToken.None);
        }

        await factory.Services.GetRequiredService<IMetricWriter>().WriteAsync(
            [Container("shop-api", "web-01", now)],
            CancellationToken.None);

        await alerts.InsertAsync(
            Alert(AlertRules.ErrorRate, AlertSubject.Service("checkout"), AlertSeverity.Critical, now),
            CancellationToken.None);
        await alerts.InsertAsync(
            Alert("db-backup-age", AlertSubject.Database(_sqlServer, "Shop"), AlertSeverity.Critical, now),
            CancellationToken.None);
        await alerts.InsertAsync(
            Alert("db-log-full", AlertSubject.Database(_sqlServer, "Shop"), AlertSeverity.Warning, now),
            CancellationToken.None);
    }

    private static AlertState Alert(string rule, AlertSubject subject, AlertSeverity severity, DateTimeOffset now) =>
        new(
            Guid.CreateVersion7(),
            rule,
            "production",
            subject,
            severity,
            0.75,
            0.75,
            0.05,
            TimeSpan.FromMinutes(5),
            now.AddMinutes(-10),
            now.AddMinutes(-10),
            null);

    private static string HostOf(string service) => service == "checkout" ? "web-01" : "web-02";

    private static string ServerOf(string service) => service == "checkout" ? "SQL-01" : "SQL-02";

    // A job's run in a trace of its own.
    private static Span Job(string service, DateTimeOffset at) => new(
        service == "checkout" ? "33333333333333333333333333333333" : "44444444444444444444444444444444",
        "0000000000000003",
        null,
        "import",
        SpanKind.Internal,
        at,
        TimeSpan.FromMilliseconds(20),
        SpanStatus.Ok,
        null,
        service,
        "production",
        HostOf(service),
        new Dictionary<string, string> { ["job.name"] = $"import-{service}" },
        new Dictionary<string, string> { ["service.name"] = service },
        [],
        [],
        SpanDropped.None);

    private static MetricPoint Container(string name, string host, DateTimeOffset now) => new(
        "container.cpu.utilization",
        MetricKind.Gauge,
        "1",
        string.Empty,
        MetricTemporality.Unspecified,
        false,
        null,
        "production",
        host,
        new Dictionary<string, string> { ["container.name"] = name, ["host.name"] = host },
        new Dictionary<string, string>(),
        now.AddMinutes(-1),
        null,
        50,
        null,
        new TelemetryBlock(AlertBlockKind.Container, name));

    // Fifteen minutes of a service's request durations, its host's CPU, and its SQL Server's database size.
    private static IEnumerable<MetricPoint> Metrics(string service, DateTimeOffset now)
    {
        var host = HostOf(service);
        var server = TelemetryBlock.Database("microsoft.sql_server", ServerOf(service));

        return Enumerable.Range(0, 16).SelectMany(minute => new[]
        {
            new MetricPoint(
                "http.server.request.duration",
                MetricKind.Histogram,
                "s",
                string.Empty,
                MetricTemporality.Cumulative,
                false,
                service,
                "production",
                host,
                new Dictionary<string, string> { ["service.name"] = service, ["host.name"] = host },
                new Dictionary<string, string> { ["http.response.status_code"] = "200", ["http.route"] = "/orders" },
                now.AddMinutes(minute - 15),
                now.AddHours(-1),
                null,
                new HistogramValue(10 * minute, null, null, null, [0.1, 1], [10 * minute, 0, 0]),
                new TelemetryBlock(AlertBlockKind.Service, service)),
            new MetricPoint(
                "system.cpu.time",
                MetricKind.Sum,
                "s",
                string.Empty,
                MetricTemporality.Cumulative,
                true,
                null,
                "production",
                host,
                new Dictionary<string, string> { ["host.name"] = host },
                new Dictionary<string, string> { ["cpu"] = "0", ["state"] = "user" },
                now.AddMinutes(minute - 15),
                now.AddHours(-1),
                15.0 * minute,
                null,
                new TelemetryBlock(AlertBlockKind.Host, host)),
            new MetricPoint(
                "sqlserver.database.size",
                MetricKind.Gauge,
                "By",
                string.Empty,
                MetricTemporality.Unspecified,
                false,
                null,
                "production",
                "db-host",
                new Dictionary<string, string>
                {
                    ["db.system.name"] = server.Engine!,
                    ["server.address"] = server.Server!,
                },
                new Dictionary<string, string> { ["database_name"] = "Shop" },
                now.AddMinutes(minute - 15),
                null,
                1e9,
                null,
                server),
        });
    }
}
