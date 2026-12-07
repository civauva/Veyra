using System.Globalization;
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
/// Every read keeps to the environments a person's teams see (VEY-134, ADR 0047): what is outside them never appears,
/// and asking for it answers 404, as for something that does not exist.
/// </summary>
[Collection(PostgresGroup.Name)]
public class EnvironmentScopeEndpointTests(PostgresFixture postgres)
{
    private const string _password = "a long enough secret";

    private static readonly string[] _production = ["production"];

    private static readonly TimeSpan _wait = TimeSpan.FromSeconds(10);

    [Fact]
    public async Task Lists_PersonWhoSeesProduction_NeverHoldStaging()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);
        using var member = await ProductionMemberAsync(factory, admin);

        Assert.Equal(_production, Environments(await GetAsync(member, "/api/v1/logs"), "items"));
        Assert.Equal(4, (await GetAsync(member, "/api/v1/logs/summary")).GetProperty("total").GetInt64());
        Assert.Equal(_production, Environments(await GetAsync(member, "/api/v1/traces"), "items"));
        Assert.Equal(_production, Environments(await GetAsync(member, "/api/v1/alerts"), "items"));
        Assert.Equal(_production, Environments(await GetAsync(member, "/api/v1/incidents?state=all"), "items"));
        Assert.Equal(_production, Environments(await GetAsync(member, "/api/v1/issues"), "items"));
        Assert.Equal(_production, Environments(await GetAsync(member, "/api/v1/jobs?range=24h"), "items"));
        Assert.Equal(_production, Environments(await GetAsync(member, "/api/v1/resources/services"), "items"));
        Assert.Equal(_production, Environments(await GetAsync(member, "/api/v1/topology"), "nodes"));

        var metrics = await GetAsync(member, "/api/v1/metrics/overview");
        Assert.Equal(_production, Environments(metrics, "services"));
        Assert.Equal(["web-production"], Names(metrics, "hosts"));
        Assert.Equal(["web-production"], Names(await GetAsync(member, "/api/v1/resources/hosts"), "items"));

        var search = await GetAsync(member, "/api/v1/search?q=checkout");
        Assert.Equal(["checkout"], Names(search.GetProperty("services"), "items"));

        var home = await GetAsync(member, "/api/v1/home");
        Assert.Equal(_production, Names(home, "environments"));
        Assert.Equal(_production, Environments(home, "blocks"));
        Assert.Equal(_production, Names(await GetAsync(member, "/api/v1/home/environments"), "environments"));

        var overview = await GetAsync(member, "/api/v1/overview");
        Assert.Equal(1, overview.GetProperty("figures").GetProperty("openAlerts").GetProperty("critical").GetInt32());
    }

    [Fact]
    public async Task Lists_Admin_SeeEveryEnvironmentAsBefore()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);
        string[] both = ["production", "staging"];

        Assert.Equal(both, Environments(await GetAsync(admin, "/api/v1/logs"), "items"));
        Assert.Equal(8, (await GetAsync(admin, "/api/v1/logs/summary")).GetProperty("total").GetInt64());
        Assert.Equal(both, Environments(await GetAsync(admin, "/api/v1/traces"), "items"));
        Assert.Equal(both, Environments(await GetAsync(admin, "/api/v1/alerts"), "items"));
        Assert.Equal(both, Environments(await GetAsync(admin, "/api/v1/incidents?state=all"), "items"));
        Assert.Equal(both, Environments(await GetAsync(admin, "/api/v1/issues"), "items"));
        Assert.Equal(both, Environments(await GetAsync(admin, "/api/v1/jobs?range=24h"), "items"));
        Assert.Superset(
            new HashSet<string>(both),
            new HashSet<string>(Environments(await GetAsync(admin, "/api/v1/topology"), "nodes")));
        Assert.Equal(both, Environments(await GetAsync(admin, "/api/v1/metrics/overview"), "services"));
        Assert.Equal(both, Names(await GetAsync(admin, "/api/v1/home"), "environments"));
        Assert.Equal(
            ["checkout", "checkout-staging"],
            Names((await GetAsync(admin, "/api/v1/search?q=checkout")).GetProperty("services"), "items").Order());
        Assert.Equal(
            2,
            (await GetAsync(admin, "/api/v1/overview")).GetProperty("figures").GetProperty("openAlerts")
                .GetProperty("critical").GetInt32());

        using var flow = await admin.GetAsync(new Uri("/api/v1/data-flow", UriKind.Relative));
        using var stagingServer = await admin.GetAsync(
            new Uri("/api/v1/metrics/databases/microsoft.sql_server/SQL-STAGING", UriKind.Relative));
        Assert.Equal(HttpStatusCode.OK, flow.StatusCode);
        Assert.Equal(HttpStatusCode.OK, stagingServer.StatusCode);
    }

    [Theory]
    [InlineData("/api/v1/logs?environment=staging")]
    [InlineData("/api/v1/logs?q=env:staging")]
    [InlineData("/api/v1/logs/summary?environment=production&environment=staging")]
    [InlineData("/api/v1/logs/export?environment=staging")]
    [InlineData("/api/v1/traces?environment=staging")]
    [InlineData("/api/v1/traces/services?environment=staging")]
    [InlineData("/api/v1/metrics/overview?environment=staging")]
    [InlineData("/api/v1/metrics/services/checkout?environment=staging")]
    [InlineData("/api/v1/resources/services?environment=staging")]
    [InlineData("/api/v1/jobs?environment=staging")]
    [InlineData("/api/v1/alerts?environment=staging")]
    [InlineData("/api/v1/alerts/summary?environment=staging")]
    [InlineData("/api/v1/incidents?environment=staging")]
    [InlineData("/api/v1/issues?environment=staging")]
    [InlineData("/api/v1/findings/n-plus-one?service=checkout&environment=staging")]
    [InlineData("/api/v1/search?q=checkout&environment=staging")]
    [InlineData("/api/v1/topology?environment=staging")]
    [InlineData("/api/v1/home?environment=staging")]
    [InlineData("/api/v1/overview?environment=staging")]
    [InlineData("/api/v1/live?environment=staging")]
    [InlineData("/api/v1/logs/stream?environment=staging")]
    public async Task Get_EnvironmentOutsideTheTeams_AnswersNotFound(string url)
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var member = await ProductionMemberAsync(factory, admin);

        using var response = await member.GetAsync(new Uri(url, UriKind.Relative));

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Not found.", problem.GetProperty("title").GetString());
    }

    [Fact]
    public async Task Get_OneThingOfStaging_AnswersNotFoundAndTheSameOfProductionIsFound()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);
        using var member = await ProductionMemberAsync(factory, admin);
        var alerts = await IdsAsync(admin, "/api/v1/alerts");
        var incidents = await IdsAsync(admin, "/api/v1/incidents?state=all");
        var issues = await IdsAsync(admin, "/api/v1/issues");
        var jobs = await IdsAsync(admin, "/api/v1/jobs?range=24h");

        string[] staging =
        [
            $"/api/v1/traces/{Trace("staging")}",
            $"/api/v1/alerts/{alerts["staging"]}",
            $"/api/v1/alerts/{alerts["staging"]}/context",
            $"/api/v1/incidents/{incidents["staging"]}",
            $"/api/v1/incidents/{incidents["staging"]}/context",
            $"/api/v1/issues/{issues["staging"]}",
            $"/api/v1/jobs/{jobs["staging"]}?range=24h",
            "/api/v1/metrics/hosts/web-staging",
            "/api/v1/metrics/services/checkout-staging",
            "/api/v1/metrics/databases/microsoft.sql_server/SQL-STAGING",
            "/api/v1/metrics/databases/microsoft.sql_server/SQL-STAGING/overview",
        ];
        string[] production =
        [
            $"/api/v1/traces/{Trace("production")}",
            $"/api/v1/alerts/{alerts["production"]}",
            $"/api/v1/incidents/{incidents["production"]}",
            $"/api/v1/issues/{issues["production"]}",
            $"/api/v1/jobs/{jobs["production"]}?range=24h",
            "/api/v1/metrics/hosts/web-production",
            "/api/v1/metrics/services/checkout",
            "/api/v1/metrics/databases/microsoft.sql_server/SQL-PRODUCTION",
        ];

        foreach (var url in staging)
        {
            using var response = await member.GetAsync(new Uri(url, UriKind.Relative));

            Assert.True(response.StatusCode == HttpStatusCode.NotFound, $"{url} answered {response.StatusCode}.");
        }

        foreach (var url in production)
        {
            using var response = await member.GetAsync(new Uri(url, UriKind.Relative));

            Assert.True(response.StatusCode == HttpStatusCode.OK, $"{url} answered {response.StatusCode}.");
        }

        using var acknowledge = await member.PostAsync(
            new Uri($"/api/v1/incidents/{incidents["staging"]}/acknowledge", UriKind.Relative),
            null);
        Assert.Equal(HttpStatusCode.NotFound, acknowledge.StatusCode);
    }

    [Fact]
    public async Task DataFlow_PersonWhoDoesNotSeeEveryEnvironment_IsRefused()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var member = await ProductionMemberAsync(factory, admin);

        using var response = await member.GetAsync(new Uri("/api/v1/data-flow", UriKind.Relative));

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Equal(
            "The data flow covers every environment.",
            (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("title").GetString());
    }

    [Fact]
    public async Task LogStream_PersonWhoSeesProduction_IsSentOnlyItsRecords()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var member = await ProductionMemberAsync(factory, admin);
        var live = factory.Services.GetRequiredService<ILiveTelemetry>();

        using var response = await member.GetAsync(
            new Uri("/api/v1/logs/stream", UriKind.Relative),
            HttpCompletionOption.ResponseHeadersRead);
        response.EnsureSuccessStatusCode();
        using var reader = new StreamReader(await response.Content.ReadAsStreamAsync());
        using var opening = new CancellationTokenSource(_wait);
        Assert.Equal(": open", await reader.ReadLineAsync(opening.Token));

        var now = DateTimeOffset.UtcNow;
        live.LogsWritten([Log("staging", "checkout-staging", now, "staged"), Log(null, "checkout", now, "nowhere")]);
        live.LogsWritten([Log("production", "checkout", now, "live")]);

        var record = await NextRecordAsync(reader);
        Assert.Equal(("live", "production"), (
            record.GetProperty("body").GetString(),
            record.GetProperty("environment").GetString()));
    }

    // A team that sees production only, with every monitoring area, and a person in it.
    private static async Task<HttpClient> ProductionMemberAsync(VeyraApiFactory factory, HttpClient admin)
    {
        using var team = await admin.PostAsJsonAsync(
            "/api/v1/teams",
            new
            {
                name = "Production",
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
                environments = _production,
                blocks = (string[]?)null,
            });
        team.EnsureSuccessStatusCode();
        var id = (await team.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString();

        using var user = await admin.PostAsJsonAsync(
            "/api/v1/users",
            new
            {
                email = "petra@example.com",
                displayName = "Petra",
                role = "Editor",
                password = _password,
                teams = new[] { id },
            });
        user.EnsureSuccessStatusCode();

        return await factory.CreateSignedInClientAsync("petra@example.com", _password);
    }

    private static async Task<JsonElement> GetAsync(HttpClient client, string url)
    {
        using var response = await client.GetAsync(new Uri(url, UriKind.Relative));
        Assert.True(response.IsSuccessStatusCode, $"{url} answered {response.StatusCode}.");

        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    // The environments of a list's rows, each once, in order.
    private static string[] Environments(JsonElement answer, string list) =>
        [
            .. answer.GetProperty(list).EnumerateArray()
                .Select(row => row.GetProperty("environment").GetString() ?? "(none)")
                .Distinct()
                .Order(StringComparer.Ordinal),
        ];

    private static string[] Names(JsonElement answer, string list) =>
        [.. answer.GetProperty(list).EnumerateArray().Select(row => row.GetProperty("name").GetString()!)];

    // The ID of the row of each environment in a list, as the admin sees it.
    private static async Task<Dictionary<string, string>> IdsAsync(HttpClient admin, string url) =>
        (await GetAsync(admin, url)).GetProperty("items").EnumerateArray()
            .GroupBy(row => row.GetProperty("environment").GetString()!)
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

    // The same estate in production and in staging: a service with logs, errors, a trace that calls a database, a job,
    // request metrics, a host, a SQL Server, and an open critical on the service.
    private static async Task SeedAsync(VeyraApiFactory factory)
    {
        var now = DateTimeOffset.UtcNow;
        var alerts = factory.Services.GetRequiredService<AlertStore>();

        foreach (var environment in new[] { "production", "staging" })
        {
            var service = ServiceOf(environment);

            await factory.Services.GetRequiredService<ILogWriter>().WriteAsync(
                [
                    Log(environment, service, now.AddMinutes(-4), "order placed"),
                    Error(environment, service, now.AddMinutes(-3)),
                    Error(environment, service, now.AddMinutes(-2)),
                    Error(environment, service, now.AddMinutes(-1)),
                ],
                CancellationToken.None);
            await factory.Services.GetRequiredService<ISpanWriter>().WriteAsync(
                Spans(environment, service, now.AddMinutes(-2)),
                CancellationToken.None);
            await factory.Services.GetRequiredService<IMetricWriter>().WriteAsync(
                [.. Metrics(environment, service, now)],
                CancellationToken.None);
            await alerts.InsertAsync(
                new AlertState(
                    Guid.CreateVersion7(),
                    AlertRules.ErrorRate,
                    environment,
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

        await factory.Services.GetRequiredService<IssueTracker>().RunAsync(CancellationToken.None);
    }

    private static string ServiceOf(string environment) =>
        environment == "production" ? "checkout" : "checkout-staging";

    private static string Trace(string environment) => environment == "production"
        ? "11111111111111111111111111111111"
        : "22222222222222222222222222222222";

    private static LogRecord Log(string? environment, string service, DateTimeOffset at, string body) => new(
        at,
        at,
        LogSeverity.Information,
        "Information",
        body,
        service,
        environment,
        null,
        null,
        new Dictionary<string, string>(),
        new Dictionary<string, string> { ["service.name"] = service });

    private static LogRecord Error(string environment, string service, DateTimeOffset at) =>
        Log(environment, service, at, "Payment failed") with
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
    private static Span[] Spans(string environment, string service, DateTimeOffset at)
    {
        var job = environment == "production"
            ? "33333333333333333333333333333333"
            : "44444444444444444444444444444444";
        var request = Span(Trace(environment), "0000000000000001", "GET /orders", environment, service, at);

        return
        [
            request with { Kind = SpanKind.Server },
            Span(Trace(environment), "0000000000000002", "SELECT", environment, service, at) with
            {
                ParentSpanId = request.SpanId,
                Kind = SpanKind.Client,
                Attributes = new Dictionary<string, string>
                {
                    ["db.system.name"] = "postgresql",
                    ["server.address"] = $"pg-{environment}",
                },
            },
            Span(job, "0000000000000003", "import", environment, service, at) with
            {
                Attributes = new Dictionary<string, string> { ["job.name"] = $"import-{environment}" },
            },
        ];
    }

    private static Span Span(
        string trace,
        string id,
        string name,
        string environment,
        string service,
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
        environment,
        $"web-{environment}",
        new Dictionary<string, string>(),
        new Dictionary<string, string> { ["service.name"] = service },
        [],
        [],
        SpanDropped.None);

    // Fifteen minutes of a service's request durations, a host's CPU, and a SQL Server's database size.
    private static IEnumerable<MetricPoint> Metrics(string environment, string service, DateTimeOffset now)
    {
        var host = $"web-{environment}";
        var server = TelemetryBlock.Database("microsoft.sql_server", $"SQL-{environment.ToUpperInvariant()}");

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
                environment,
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
                environment,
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
                environment,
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
