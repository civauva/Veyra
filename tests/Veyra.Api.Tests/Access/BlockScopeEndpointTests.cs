using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.Issues;
using Veyra.Core.Alerts;
using Veyra.Core.Metrics;
using Veyra.Core.Telemetry;
using Veyra.Core.Traces;
using Veyra.Testing;

namespace Veyra.Api.Tests.Access;

/// <summary>
/// Within their environments, every read keeps to the blocks a person's teams see (VEY-134, ADR 0047): a system's
/// blocks as the topology catalog has them now, and single blocks. What is outside never appears, and asking for it
/// answers 404.
/// </summary>
[Collection(PostgresGroup.Name)]
public class BlockScopeEndpointTests(PostgresFixture postgres)
{
    private const string _password = "a long enough secret";

    private const string _shop = "shop";

    private static readonly string[] _checkout = ["checkout"];

    private static readonly TimeSpan _wait = TimeSpan.FromSeconds(10);

    [Fact]
    public async Task Lists_PersonWhoSeesASystemAndAHost_NeverHoldTheOtherBlocks()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);
        await SaveCatalogAsync(admin, "service:production:checkout");
        using var member = await MemberAsync(factory, admin);

        // A log of another service sent from the host the person sees is theirs too.
        Assert.Equal(["checkout", "cron"], Distinct(await GetAsync(member, "/api/v1/logs"), "items", "serviceName"));
        Assert.Equal(5, (await GetAsync(member, "/api/v1/logs/summary")).GetProperty("total").GetInt64());
        Assert.Equal(_checkout, Distinct(await GetAsync(member, "/api/v1/traces"), "items", "service"));
        Assert.Equal(_checkout, BlockNames(await GetAsync(member, "/api/v1/alerts"), "items"));
        Assert.Equal(_checkout, IncidentBlocks(await GetAsync(member, "/api/v1/incidents?state=all")));
        Assert.Equal(_checkout, Distinct(await GetAsync(member, "/api/v1/issues"), "items", "service"));
        Assert.Equal(_checkout, BlockNames(await GetAsync(member, "/api/v1/jobs?range=24h"), "items"));
        Assert.Equal(_checkout, Distinct(await GetAsync(member, "/api/v1/resources/services"), "items", "name"));
        Assert.Equal(["web-01"], Distinct(await GetAsync(member, "/api/v1/resources/hosts"), "items", "name"));
        Assert.Equal(["SQL-01"], Distinct(await GetAsync(member, "/api/v1/resources/databases"), "items", "server"));

        var metrics = await GetAsync(member, "/api/v1/metrics/overview");
        Assert.Equal(_checkout, Distinct(metrics, "services", "name"));
        Assert.Equal(["web-01"], Distinct(metrics, "hosts", "name"));
        Assert.Equal(["SQL-01"], Distinct(metrics, "databases", "server"));

        Assert.Equal(
            ["database:production:microsoft.sql_server SQL-01", "service:production:checkout"],
            Distinct(await GetAsync(member, "/api/v1/topology"), "nodes", "id"));

        var search = await GetAsync(member, "/api/v1/search?q=checkout");
        Assert.Equal(_checkout, Distinct(search.GetProperty("services"), "items", "name"));
        Assert.Empty((await GetAsync(member, "/api/v1/search?q=billing")).GetProperty("services")
            .GetProperty("items").EnumerateArray());
        Assert.Equal(
            ["web-01"],
            Distinct((await GetAsync(member, "/api/v1/search?q=web")).GetProperty("hosts"), "items", "name"));

        var home = await GetAsync(member, "/api/v1/home");
        Assert.Equal(_checkout, Distinct(home, "blocks", "name"));

        var overview = await GetAsync(member, "/api/v1/overview");
        Assert.Equal(1, overview.GetProperty("figures").GetProperty("openAlerts").GetProperty("critical").GetInt32());
        Assert.Equal(JsonValueKind.Null, overview.GetProperty("ingestion").ValueKind);
    }

    [Fact]
    public async Task Traces_AttributeOnlyAnotherServicesSpanCarries_FindNoTraceOfTheirs()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var at = DateTimeOffset.UtcNow.AddMinutes(-2);
        var request = Span(Trace("checkout"), "0000000000000001", "POST /orders", "checkout", "web-01", at) with
        {
            Kind = SpanKind.Server,
        };

        // A checkout request that called billing: only billing's span carries the customer.
        await factory.Services.GetRequiredService<ISpanWriter>().WriteAsync(
            [
                request,
                Span(Trace("checkout"), "0000000000000002", "charge", "billing", "web-02", at) with
                {
                    ParentSpanId = request.SpanId,
                    Kind = SpanKind.Server,
                    Attributes = new Dictionary<string, string> { ["customer.id"] = "88412" },
                },
            ],
            CancellationToken.None);
        var team = await TeamAsync(admin, "Checkout", ["production"], ["service:production:checkout"]);
        using var member = await PersonAsync(factory, admin, team);
        const string query = "/api/v1/traces?q=customer.id%3A88412";
        const string count = "/api/v1/traces/count?q=customer.id%3A88412";

        // The admin, who sees billing, finds the request through billing's span.
        Assert.Single((await GetAsync(admin, query)).GetProperty("items").EnumerateArray());
        Assert.Equal(1, (await GetAsync(admin, count)).GetProperty("count").GetInt64());

        // The person sees checkout's request but not billing's span, so it cannot say what billing's span carries.
        Assert.Single((await GetAsync(member, "/api/v1/traces")).GetProperty("items").EnumerateArray());
        Assert.Empty((await GetAsync(member, query)).GetProperty("items").EnumerateArray());
        Assert.Equal(0, (await GetAsync(member, count)).GetProperty("count").GetInt64());
    }

    [Fact]
    public async Task Lists_Admin_SeeEveryBlockAsBefore()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);
        await SaveCatalogAsync(admin, "service:production:checkout");
        string[] both = ["billing", "checkout"];

        Assert.Equal(
            ["billing", "checkout", "cron"],
            Distinct(await GetAsync(admin, "/api/v1/logs"), "items", "serviceName"));
        Assert.Equal(both, Distinct(await GetAsync(admin, "/api/v1/traces"), "items", "service"));
        Assert.Equal(both, BlockNames(await GetAsync(admin, "/api/v1/alerts"), "items"));
        Assert.Equal(both, Distinct(await GetAsync(admin, "/api/v1/issues"), "items", "service"));
        Assert.Equal(both, Distinct(await GetAsync(admin, "/api/v1/resources/services"), "items", "name"));
        Assert.Equal(
            ["SQL-01", "SQL-02"],
            Distinct(await GetAsync(admin, "/api/v1/resources/databases"), "items", "server"));
        Assert.Equal(
            2,
            (await GetAsync(admin, "/api/v1/overview")).GetProperty("figures").GetProperty("openAlerts")
                .GetProperty("critical").GetInt32());

        using var flow = await admin.GetAsync(new Uri("/api/v1/data-flow", UriKind.Relative));
        Assert.Equal(HttpStatusCode.OK, flow.StatusCode);
    }

    [Fact]
    public async Task Get_OneThingOfAnotherBlock_AnswersNotFoundAndTheSameOfTheirsIsFound()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);
        await SaveCatalogAsync(admin, "service:production:checkout");
        using var member = await MemberAsync(factory, admin);
        var alerts = await IdsAsync(admin, "/api/v1/alerts", row => row.GetProperty("block").GetProperty("name"));
        var issues = await IdsAsync(admin, "/api/v1/issues", row => row.GetProperty("service"));
        var jobs = await IdsAsync(admin, "/api/v1/jobs?range=24h", row => row.GetProperty("block").GetProperty("name"));
        var incidents = await IdsAsync(
            admin,
            "/api/v1/incidents?state=all",
            row => row.GetProperty("blocks")[0].GetProperty("name"));

        string[] theirs =
        [
            $"/api/v1/traces/{Trace("checkout")}",
            $"/api/v1/alerts/{alerts["checkout"]}",
            $"/api/v1/alerts/{alerts["checkout"]}/context",
            $"/api/v1/incidents/{incidents["checkout"]}",
            $"/api/v1/incidents/{incidents["checkout"]}/summary",
            $"/api/v1/issues/{issues["checkout"]}",
            $"/api/v1/jobs/{jobs["checkout"]}?range=24h",
            "/api/v1/metrics/hosts/web-01",
            "/api/v1/metrics/services/checkout",
            "/api/v1/metrics/databases/microsoft.sql_server/SQL-01",
        ];
        string[] others =
        [
            $"/api/v1/traces/{Trace("billing")}",
            $"/api/v1/alerts/{alerts["billing"]}",
            $"/api/v1/alerts/{alerts["billing"]}/context",
            $"/api/v1/incidents/{incidents["billing"]}",
            $"/api/v1/incidents/{incidents["billing"]}/context",
            $"/api/v1/incidents/{incidents["billing"]}/summary",
            $"/api/v1/issues/{issues["billing"]}",
            $"/api/v1/jobs/{jobs["billing"]}?range=24h",
            "/api/v1/metrics/hosts/web-02",
            "/api/v1/metrics/services/billing",
            "/api/v1/metrics/databases/microsoft.sql_server/SQL-02",
            "/api/v1/metrics/databases/microsoft.sql_server/SQL-02/overview",
            "/api/v1/code?service=billing&file=Billing.cs&line=1",
        ];

        foreach (var url in theirs)
        {
            using var response = await member.GetAsync(new Uri(url, UriKind.Relative));

            Assert.True(response.StatusCode == HttpStatusCode.OK, $"{url} answered {response.StatusCode}.");
        }

        foreach (var url in others)
        {
            using var response = await member.GetAsync(new Uri(url, UriKind.Relative));

            Assert.True(response.StatusCode == HttpStatusCode.NotFound, $"{url} answered {response.StatusCode}.");
        }
    }

    [Fact]
    public async Task Incident_SomeOfItsAlertsOnBlocksNotSeen_TakesItsTitleAndTimesFromTheAlertsSeen()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow;

        // ledger runs on web-01, which the person sees; ledger itself they do not. Its series come first, so the
        // grouping knows it runs there.
        await factory.Services.GetRequiredService<IMetricWriter>().WriteAsync(
            [.. Metrics("ledger", "web-01", now)],
            CancellationToken.None);
        await SeedAsync(factory);
        await SaveCatalogAsync(admin, "service:production:checkout");
        using var member = await MemberAsync(factory, admin);
        var alerts = factory.Services.GetRequiredService<AlertStore>();
        var diskOpened = now.AddMinutes(-4);
        await alerts.InsertAsync(
            new AlertState(
                Guid.CreateVersion7(),
                AlertRules.ErrorRate,
                "production",
                AlertSubject.Service("ledger"),
                AlertSeverity.Critical,
                0.75,
                0.75,
                0.05,
                TimeSpan.FromMinutes(5),
                now.AddMinutes(-5),
                now.AddMinutes(-5),
                null),
            CancellationToken.None);
        await alerts.InsertAsync(
            new AlertState(
                Guid.CreateVersion7(),
                AlertRules.DiskSpace,
                "production",
                AlertSubject.Host("web-01", "/"),
                AlertSeverity.Warning,
                0.91,
                0.91,
                0.9,
                TimeSpan.FromMinutes(5),
                diskOpened,
                diskOpened,
                null),
            CancellationToken.None);
        var ledger = (await GetAsync(admin, "/api/v1/incidents?state=all")).GetProperty("items").EnumerateArray()
            .Single(row => row.GetProperty("title").GetString()!.Contains("ledger", StringComparison.Ordinal));
        var id = ledger.GetProperty("id").GetString();
        Assert.Equal(2, ledger.GetProperty("alertCount").GetInt32());

        var listed = (await GetAsync(member, "/api/v1/incidents?state=all")).GetProperty("items").EnumerateArray()
            .Single(row => row.GetProperty("id").GetString() == id);
        var item = (await GetAsync(member, $"/api/v1/incidents/{id}")).GetProperty("incident");
        var summary = await GetAsync(member, $"/api/v1/incidents/{id}/summary");

        foreach (var seen in new[] { listed, item, summary })
        {
            Assert.Equal("disk / on web-01 is 91% full", seen.GetProperty("title").GetString());
            Assert.Equal(diskOpened, seen.GetProperty("openedAt").GetDateTimeOffset(), TimeSpan.FromMilliseconds(1));
        }

        Assert.Equal("Warning", listed.GetProperty("severity").GetString());
        Assert.Equal("Warning", summary.GetProperty("health").GetString());
    }

    [Fact]
    public async Task Catalog_BlockMovedIntoTheSystem_IsSeenWithoutSigningInAgain()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);
        await SaveCatalogAsync(admin, "service:production:checkout");
        using var member = await MemberAsync(factory, admin);
        Assert.Equal(_checkout, Distinct(await GetAsync(member, "/api/v1/resources/services"), "items", "name"));

        await SaveCatalogAsync(admin, "service:production:checkout", "service:production:billing");

        Assert.Equal(
            ["billing", "checkout"],
            Distinct(await GetAsync(member, "/api/v1/resources/services"), "items", "name"));
        using var billing = await member.GetAsync(new Uri("/api/v1/metrics/services/billing", UriKind.Relative));
        Assert.Equal(HttpStatusCode.OK, billing.StatusCode);
    }

    [Fact]
    public async Task DataFlowAndStorage_PersonWhoSeesSomeBlocks_AreRefusedOrLeftOut()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);
        await SaveCatalogAsync(admin, "service:production:checkout");
        using var member = await MemberAsync(factory, admin, everyEnvironment: true);

        using var flow = await member.GetAsync(new Uri("/api/v1/data-flow", UriKind.Relative));
        Assert.Equal(HttpStatusCode.Forbidden, flow.StatusCode);

        var usage = (await GetAsync(member, "/api/v1/metrics/overview")).GetProperty("usage");
        Assert.Equal(JsonValueKind.Null, usage.GetProperty("series").ValueKind);
        Assert.Equal(JsonValueKind.Null, usage.GetProperty("usedBytes").ValueKind);
        Assert.Equal(JsonValueKind.Null, usage.GetProperty("pointsPerSecond").ValueKind);
        Assert.Equal(JsonValueKind.Null, (await GetAsync(member, "/api/v1/home")).GetProperty("storage").ValueKind);

        var adminUsage = (await GetAsync(admin, "/api/v1/metrics/overview")).GetProperty("usage");
        Assert.True(adminUsage.GetProperty("series").GetInt32() > 0);
        Assert.Equal(JsonValueKind.Object, (await GetAsync(admin, "/api/v1/home")).GetProperty("storage").ValueKind);
    }

    [Fact]
    public async Task LogStream_PersonWhoSeesSomeBlocks_IsSentOnlyTheirRecords()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SaveCatalogAsync(admin, "service:production:checkout");
        using var member = await MemberAsync(factory, admin);
        var live = factory.Services.GetRequiredService<ILiveTelemetry>();

        using var response = await member.GetAsync(
            new Uri("/api/v1/logs/stream", UriKind.Relative),
            HttpCompletionOption.ResponseHeadersRead);
        response.EnsureSuccessStatusCode();
        using var reader = new StreamReader(await response.Content.ReadAsStreamAsync());
        using var opening = new CancellationTokenSource(_wait);
        Assert.Equal(": open", await reader.ReadLineAsync(opening.Token));

        var now = DateTimeOffset.UtcNow;
        live.LogsWritten([Log("billing", "web-02", now, "hidden")]);
        live.LogsWritten([Log("checkout", "web-01", now, "seen")]);

        var record = await NextRecordAsync(reader);
        Assert.Equal(("seen", "checkout"), (
            record.GetProperty("body").GetString(),
            record.GetProperty("serviceName").GetString()));
    }

    [Fact]
    public async Task Lists_PersonInAWholeEnvironmentTeamAndASystemTeamOfAnother_SeesEachTeamsGrantOnly()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);
        await SeedStagingAsync(factory);
        await SaveCatalogAsync(admin, "service:staging:checkout");
        var production = await TeamAsync(admin, "All of production", ["production"], null);
        var staging = await TeamAsync(admin, "Shop in staging", ["staging"], [$"system:{_shop}"]);
        using var member = await PersonAsync(factory, admin, production, staging);
        string[] expected = ["production/billing", "production/checkout", "staging/checkout"];

        Assert.Equal(
            ["production/billing", "production/checkout", "production/cron", "staging/checkout"],
            Pairs(await GetAsync(member, "/api/v1/logs?limit=500"), "items", row => row.GetProperty("serviceName")));
        Assert.Equal(
            expected,
            Pairs(await GetAsync(member, "/api/v1/resources/services"), "items", row => row.GetProperty("name")));
        Assert.Equal(
            expected,
            Pairs(await GetAsync(member, "/api/v1/metrics/overview"), "services", row => row.GetProperty("name")));
        Assert.Equal(
            expected,
            Pairs(
                await GetAsync(member, "/api/v1/alerts"),
                "items",
                row => row.GetProperty("block").GetProperty("name")));
        Assert.Equal(
            ["production/web-01", "production/web-02"],
            Pairs(await GetAsync(member, "/api/v1/metrics/overview"), "hosts", row => row.GetProperty("name")));

        using var stagingBilling = await member.GetAsync(
            new Uri("/api/v1/metrics/services/billing?environment=staging", UriKind.Relative));
        Assert.Equal(HttpStatusCode.NotFound, stagingBilling.StatusCode);
    }

    // The same two services, hosts, and logs in staging, without traces, and a critical alert on each service.
    private static async Task SeedStagingAsync(VeyraApiFactory factory)
    {
        var now = DateTimeOffset.UtcNow;
        var alerts = factory.Services.GetRequiredService<AlertStore>();

        foreach (var service in new[] { "checkout", "billing" })
        {
            var host = HostOf(service);

            await factory.Services.GetRequiredService<ILogWriter>().WriteAsync(
                [
                    Log(service, host, now.AddMinutes(-4), "order placed") with { Environment = "staging" },
                    Log("cron", "web-01", now.AddMinutes(-3), "nightly clean-up") with { Environment = "staging" },
                ],
                CancellationToken.None);
            await factory.Services.GetRequiredService<IMetricWriter>().WriteAsync(
                [.. Metrics(service, host, now).Select(Staged)],
                CancellationToken.None);
            await alerts.InsertAsync(
                new AlertState(
                    Guid.CreateVersion7(),
                    AlertRules.ErrorRate,
                    "staging",
                    AlertSubject.Service(service),
                    AlertSeverity.Critical,
                    0.75,
                    0.75,
                    0.05,
                    TimeSpan.FromMinutes(5),
                    now.AddMinutes(-10),
                    now.AddMinutes(-10),
                    null),
                CancellationToken.None);
        }
    }

    // A point of staging: its own series, as its resource names the environment.
    private static MetricPoint Staged(MetricPoint point) => point with
    {
        Environment = "staging",
        ResourceAttributes = new Dictionary<string, string>(point.ResourceAttributes)
        {
            ["deployment.environment.name"] = "staging",
        },
    };

    // Each row's environment and name, as environment/name, each once, in order.
    private static string[] Pairs(JsonElement answer, string list, Func<JsonElement, JsonElement> name) =>
        [
            .. answer.GetProperty(list).EnumerateArray()
                .Select(row => $"{row.GetProperty("environment").GetString()}/{name(row).GetString()}")
                .Distinct()
                .Order(StringComparer.Ordinal),
        ];

    // A team that sees the shop system and one host, in production or in every environment, with every monitoring
    // area, and a person in it.
    private static async Task<HttpClient> MemberAsync(
        VeyraApiFactory factory,
        HttpClient admin,
        bool everyEnvironment = false)
    {
        var team = await TeamAsync(
            admin,
            "Shop",
            everyEnvironment ? null : ["production"],
            [$"system:{_shop}", "host:production:web-01"]);

        return await PersonAsync(factory, admin, team);
    }

    // A team with every monitoring area, seeing these environments and blocks; null for every one.
    private static async Task<string> TeamAsync(
        HttpClient admin,
        string name,
        string[]? environments,
        string[]? blocks)
    {
        using var team = await admin.PostAsJsonAsync(
            "/api/v1/teams",
            new
            {
                name,
                areas = new Dictionary<string, string>
                {
                    ["overview"] = "view",
                    ["logs"] = "view",
                    ["traces"] = "view",
                    ["metrics"] = "view",
                    ["databases"] = "view",
                    ["jobs"] = "view",
                    ["alerts"] = "edit",
                    ["issues"] = "view",
                    ["topology"] = "view",
                    ["data-flow"] = "view",
                },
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

    // A person in these teams, signed in.
    private static async Task<HttpClient> PersonAsync(VeyraApiFactory factory, HttpClient admin, params string[] teams)
    {
        using var user = await admin.PostAsJsonAsync(
            "/api/v1/users",
            new
            {
                email = "sanja@example.com",
                displayName = "Sanja",
                role = "Editor",
                password = _password,
                teams,
            });
        user.EnsureSuccessStatusCode();

        return await factory.CreateSignedInClientAsync("sanja@example.com", _password);
    }

    // The shop system: the given services and the first SQL Server. A save names the version it was read at (ADR 0046).
    private static async Task SaveCatalogAsync(HttpClient admin, params string[] services)
    {
        var current = await admin.GetFromJsonAsync<JsonElement>("/api/v1/topology/catalog");

        using var saved = await admin.PutAsJsonAsync(
            "/api/v1/topology/catalog",
            new
            {
                version = current.GetProperty("version").GetInt64(),
                systems = new[] { new { id = _shop, name = "Shop", criticality = (string?)null } },
                nodes = services.Append("database:production:microsoft.sql_server SQL-01")
                    .Select(node => new
                    {
                        id = node,
                        system = _shop,
                        criticality = (string?)null,
                        pinned = (object?)null,
                        hidden = false,
                    })
                    .ToArray(),
                edges = Array.Empty<object>(),
            });
        saved.EnsureSuccessStatusCode();
    }

    private static async Task<JsonElement> GetAsync(HttpClient client, string url)
    {
        using var response = await client.GetAsync(new Uri(url, UriKind.Relative));
        Assert.True(response.IsSuccessStatusCode, $"{url} answered {response.StatusCode}.");

        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    // A property of a list's rows, each once, in order.
    private static string[] Distinct(JsonElement answer, string list, string property) =>
        [
            .. answer.GetProperty(list).EnumerateArray()
                .Select(row => row.GetProperty(property).GetString()!)
                .Distinct()
                .Order(StringComparer.Ordinal),
        ];

    private static string[] BlockNames(JsonElement answer, string list) =>
        [
            .. answer.GetProperty(list).EnumerateArray()
                .Select(row => row.GetProperty("block").GetProperty("name").GetString()!)
                .Distinct()
                .Order(StringComparer.Ordinal),
        ];

    private static string[] IncidentBlocks(JsonElement answer) =>
        [
            .. answer.GetProperty("items").EnumerateArray()
                .SelectMany(row => row.GetProperty("blocks").EnumerateArray())
                .Select(block => block.GetProperty("name").GetString()!)
                .Distinct()
                .Order(StringComparer.Ordinal),
        ];

    // The ID of the row of each block in a list, as the admin sees it.
    private static async Task<Dictionary<string, string>> IdsAsync(
        HttpClient admin,
        string url,
        Func<JsonElement, JsonElement> block) =>
        (await GetAsync(admin, url)).GetProperty("items").EnumerateArray()
            .GroupBy(row => block(row).GetString()!)
            .ToDictionary(group => group.Key, group => group.First().GetProperty("id").ToString());

    private static async Task<JsonElement> NextRecordAsync(StreamReader reader)
    {
        using var timeout = new CancellationTokenSource(_wait);
        string? name = null;

        while (await reader.ReadLineAsync(timeout.Token) is { } line)
        {
            if (line.StartsWith("event: ", StringComparison.Ordinal))
            {
                name = line["event: ".Length..];
            }
            else if (name == "record" && line.StartsWith("data: ", StringComparison.Ordinal))
            {
                return JsonDocument.Parse(line["data: ".Length..]).RootElement.Clone();
            }
        }

        throw new Xunit.Sdk.XunitException("The stream ended.");
    }

    // Two services in production, each on its own host, each with logs, errors, a trace, a job, request metrics, an
    // open critical, and a SQL Server; and a log of a third service sent from the first host.
    private static async Task SeedAsync(VeyraApiFactory factory)
    {
        var now = DateTimeOffset.UtcNow;
        var alerts = factory.Services.GetRequiredService<AlertStore>();

        foreach (var service in new[] { "checkout", "billing" })
        {
            var host = HostOf(service);

            await factory.Services.GetRequiredService<ILogWriter>().WriteAsync(
                [
                    Log(service, host, now.AddMinutes(-4), "order placed"),
                    Error(service, host, now.AddMinutes(-3)),
                    Error(service, host, now.AddMinutes(-2)),
                    Error(service, host, now.AddMinutes(-1)),
                ],
                CancellationToken.None);
            await factory.Services.GetRequiredService<ISpanWriter>().WriteAsync(
                Spans(service, host, now.AddMinutes(-2)),
                CancellationToken.None);
            await factory.Services.GetRequiredService<IMetricWriter>().WriteAsync(
                [.. Metrics(service, host, now)],
                CancellationToken.None);
            await alerts.InsertAsync(
                new AlertState(
                    Guid.CreateVersion7(),
                    AlertRules.ErrorRate,
                    "production",
                    AlertSubject.Service(service),
                    AlertSeverity.Critical,
                    0.75,
                    0.75,
                    0.05,
                    TimeSpan.FromMinutes(5),
                    now.AddMinutes(-10),
                    now.AddMinutes(-10),
                    null),
                CancellationToken.None);
        }

        await factory.Services.GetRequiredService<ILogWriter>().WriteAsync(
            [Log("cron", "web-01", now.AddMinutes(-2), "nightly clean-up")],
            CancellationToken.None);
        await factory.Services.GetRequiredService<IssueTracker>().RunAsync(CancellationToken.None);
    }

    private static string HostOf(string service) => service == "checkout" ? "web-01" : "web-02";

    private static string ServerOf(string service) => service == "checkout" ? "SQL-01" : "SQL-02";

    private static string Trace(string service) => service == "checkout"
        ? "11111111111111111111111111111111"
        : "22222222222222222222222222222222";

    private static LogRecord Log(string service, string host, DateTimeOffset at, string body) => new(
        at,
        at,
        LogSeverity.Information,
        "Information",
        body,
        service,
        "production",
        null,
        null,
        new Dictionary<string, string>(),
        new Dictionary<string, string> { ["service.name"] = service, ["host.name"] = host },
        HostName: host);

    private static LogRecord Error(string service, string host, DateTimeOffset at) =>
        Log(service, host, at, "Payment failed") with
        {
            Severity = LogSeverity.Error,
            SeverityText = "Error",
            Attributes = new Dictionary<string, string>
            {
                ["exception.type"] = "System.TimeoutException",
                ["exception.message"] = "The PSP did not answer",
                ["code.function.name"] = "PspClient.Authorize",
            },
        };

    // A request that reads a database, and a job's run in a trace of its own.
    private static Span[] Spans(string service, string host, DateTimeOffset at)
    {
        var job = service == "checkout"
            ? "33333333333333333333333333333333"
            : "44444444444444444444444444444444";
        var request = Span(Trace(service), "0000000000000001", "GET /orders", service, host, at);

        return
        [
            request with { Kind = SpanKind.Server },
            Span(Trace(service), "0000000000000002", "SELECT", service, host, at) with
            {
                ParentSpanId = request.SpanId,
                Kind = SpanKind.Client,
                Attributes = new Dictionary<string, string>
                {
                    ["db.system.name"] = "postgresql",
                    ["server.address"] = $"pg-{service}",
                },
            },
            Span(job, "0000000000000003", "import", service, host, at) with
            {
                Attributes = new Dictionary<string, string> { ["job.name"] = $"import-{service}" },
            },
        ];
    }

    private static Span Span(
        string trace,
        string id,
        string name,
        string service,
        string host,
        DateTimeOffset at) => new(
        trace,
        id,
        null,
        name,
        SpanKind.Internal,
        at,
        TimeSpan.FromMilliseconds(20),
        SpanStatus.Ok,
        null,
        service,
        "production",
        host,
        new Dictionary<string, string>(),
        new Dictionary<string, string> { ["service.name"] = service },
        [],
        [],
        SpanDropped.None);

    // Fifteen minutes of a service's request durations, its host's CPU, and its SQL Server's database size.
    private static IEnumerable<MetricPoint> Metrics(string service, string host, DateTimeOffset now)
    {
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
