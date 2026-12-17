using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using Microsoft.Extensions.DependencyInjection;
using Veyra.Core.Telemetry;
using Veyra.Testing;

namespace Veyra.Api.Tests.Ingestion;

/// <summary>
/// Browser ingestion end to end (ADR 0038): a browser app added on Settings, its key, its site, its limits, and the
/// filter that writes its records as its own service without personal data.
/// </summary>
[Collection(PostgresGroup.Name)]
public class BrowserHttpTests(PostgresFixture postgres)
{
    private const string _site = "https://app.example.com";

    [Fact]
    public async Task Preflight_ListedSite_IsAllowedForADay()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        await CreateAppAsync(factory);
        using var client = factory.CreateHttpsClient();
        using var request = Preflight("/browser/v1/logs", _site);

        using var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Equal(_site, Header(response, "Access-Control-Allow-Origin"));
        Assert.Equal("POST", Header(response, "Access-Control-Allow-Methods"));
        Assert.Contains("authorization", Header(response, "Access-Control-Allow-Headers"), StringComparison.Ordinal);
        Assert.Equal("86400", Header(response, "Access-Control-Max-Age"));
    }

    [Fact]
    public async Task Preflight_OtherSite_IsForbiddenWithoutCorsHeaders()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        await CreateAppAsync(factory);
        using var client = factory.CreateHttpsClient();
        using var request = Preflight("/browser/v1/traces", "https://evil.example.net");

        using var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.Null(Header(response, "Access-Control-Allow-Origin"));
    }

    [Fact]
    public async Task PostLogs_FromItsSite_AreStoredAsTheAppWithoutPersonalData()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        var app = await CreateAppAsync(factory);
        using var client = BrowserClient(factory, app.Secret, _site);

        using var response = await client.PostAsync(
            new Uri("/browser/v1/logs", UriKind.Relative),
            Json(Logs("Login failed for jane@example.com", service: "payments-api", environment: "staging")));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(_site, Header(response, "Access-Control-Allow-Origin"));
        var stored = await WaitForAsync(factory, "Login failed for [email]");
        Assert.Equal("vpower-web", stored.ServiceName);
        Assert.Equal("production", stored.Environment);
        Assert.Equal("https://app.example.com/vehicles/42", stored.Attributes["url.full"]);
        Assert.False(stored.Attributes.ContainsKey("enduser.id"));
        Assert.False(stored.ResourceAttributes.ContainsKey("host.name"));
        Assert.Null(stored.HostName);
    }

    [Fact]
    public async Task PostLogs_FromAnotherSite_AreRefusedAndCounted()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        var app = await CreateAppAsync(factory);
        using var client = BrowserClient(factory, app.Secret, "https://evil.example.net");

        using var response = await client.PostAsync(new Uri("/browser/v1/logs", UriKind.Relative), Json(Logs("x")));

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        var listed = await ListAppsAsync(factory);
        Assert.Equal(1, listed[0].LastHour.RefusedByOrigin);
        Assert.Equal("https://evil.example.net", listed[0].Seen.RefusedOrigin);
    }

    [Fact]
    public async Task PostLogs_WithoutAnOrigin_AreRefused()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        var app = await CreateAppAsync(factory);
        using var client = BrowserClient(factory, app.Secret, origin: null);

        using var response = await client.PostAsync(new Uri("/browser/v1/logs", UriKind.Relative), Json(Logs("x")));

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task PostLogs_ServersIngestionKey_IsUnauthorizedOnTheBrowserEndpoint()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        await CreateAppAsync(factory);
        using var admin = await SignInAsync(factory);
        using var created = await admin.PostAsJsonAsync("/api/v1/ingestion-keys", new { name = "server" });
        var serverKey = (await created.Content.ReadFromJsonAsync<CreatedKey>())!.Secret;
        using var client = BrowserClient(factory, serverKey, _site);

        using var response = await client.PostAsync(new Uri("/browser/v1/logs", UriKind.Relative), Json(Logs("x")));

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task PostLogs_BrowserKeyOnTheServerAddress_AreStoredAsTheAppWithoutPersonalData()
    {
        // ADR 0087: one address for every sender; the key says which path a request takes.
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        var app = await CreateAppAsync(factory);
        using var client = BrowserClient(factory, app.Secret, _site);

        using var response = await client.PostAsync(
            new Uri("/v1/logs", UriKind.Relative),
            Json(Logs("Sent from jane@example.com", service: "payments-api")));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(_site, Header(response, "Access-Control-Allow-Origin"));
        var stored = await WaitForAsync(factory, "Sent from [email]");
        Assert.Equal("vpower-web", stored.ServiceName);
        Assert.False(stored.ResourceAttributes.ContainsKey("host.name"));
        var listed = await ListAppsAsync(factory);
        Assert.Equal(1, listed[0].LastHour.Taken);
        Assert.Equal(_site, listed[0].Seen.TakenOrigin);
    }

    [Fact]
    public async Task PostLogs_BrowserKeyOnTheServerAddressFromAnotherSite_AreRefused()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        var app = await CreateAppAsync(factory);
        using var client = BrowserClient(factory, app.Secret, "https://evil.example.net");

        using var response = await client.PostAsync(new Uri("/v1/logs", UriKind.Relative), Json(Logs("x")));

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task Preflight_ServerAddressListedSite_IsAllowed()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        await CreateAppAsync(factory);
        using var client = factory.CreateHttpsClient();
        using var request = Preflight("/v1/traces", _site);

        using var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Equal(_site, Header(response, "Access-Control-Allow-Origin"));
    }

    [Fact]
    public async Task PostLogs_ResourceWithoutTheSdkLanguage_IsMarkedAsTheBrowsers()
    {
        // ADR 0087: Veyra knows a browser sent it from the key, not from how the page built its resource.
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        var app = await CreateAppAsync(factory);
        using var client = BrowserClient(factory, app.Secret, _site);

        using var response = await client.PostAsync(new Uri("/v1/logs", UriKind.Relative), Json(Logs("marked")));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var stored = await WaitForAsync(factory, "marked");
        Assert.Equal("webjs", stored.ResourceAttributes["telemetry.sdk.language"]);
    }

    [Fact]
    public async Task PostLogs_FromLocalhostOnAnyPort_AreStoredOnlyWhenLocalDevelopmentIsAllowed()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        var closed = await CreateAppAsync(factory);
        using var refused = BrowserClient(factory, closed.Secret, "https://localhost:7074");

        using var before = await refused.PostAsync(new Uri("/v1/logs", UriKind.Relative), Json(Logs("x")));

        Assert.Equal(HttpStatusCode.Forbidden, before.StatusCode);

        var open = await CreateAppAsync(
            factory,
            service: "vpower-dev",
            environment: "development",
            localDevelopment: true,
            another: true);
        using var allowed = BrowserClient(factory, open.Secret, "http://127.0.0.1:5173");
        using var preflight = Preflight("/v1/logs", "https://localhost:7074");
        using var preflightAnswer = await factory.CreateHttpsClient().SendAsync(preflight);

        using var after = await allowed.PostAsync(new Uri("/v1/logs", UriKind.Relative), Json(Logs("from my machine")));

        Assert.Equal(HttpStatusCode.NoContent, preflightAnswer.StatusCode);
        Assert.Equal(HttpStatusCode.OK, after.StatusCode);
        Assert.Equal("vpower-dev", (await WaitForAsync(factory, "from my machine")).ServiceName);
    }

    [Fact]
    public async Task PostLogs_OverTheVisitorLimit_AreRefusedWithRetryAfterAndCounted()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        var app = await CreateAppAsync(factory, visitorLimit: 1);
        using var client = BrowserClient(factory, app.Secret, _site);

        using var first = await client.PostAsync(new Uri("/browser/v1/logs", UriKind.Relative), Json(Logs("one")));
        using var second = await client.PostAsync(new Uri("/browser/v1/logs", UriKind.Relative), Json(Logs("two")));

        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        Assert.Equal(HttpStatusCode.TooManyRequests, second.StatusCode);
        Assert.NotNull(second.Headers.RetryAfter);
        var listed = await ListAppsAsync(factory);
        Assert.Equal(1, listed[0].LastHour.Taken);
        Assert.Equal(1, listed[0].LastHour.RefusedByLimit);
    }

    [Fact]
    public async Task PostLogs_ReplacedKey_IsUnauthorizedAtOnce()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        var app = await CreateAppAsync(factory);
        using var client = BrowserClient(factory, app.Secret, _site);
        using var before = await client.PostAsync(new Uri("/browser/v1/logs", UriKind.Relative), Json(Logs("x")));
        using var admin = await SignInAsync(factory);

        using var replaced = await admin.PostAsync(
            new Uri($"/api/v1/browser-apps/{app.App.Id}/key", UriKind.Relative),
            content: null);
        using var after = await client.PostAsync(new Uri("/browser/v1/logs", UriKind.Relative), Json(Logs("x")));

        Assert.Equal(HttpStatusCode.OK, before.StatusCode);
        Assert.Equal(HttpStatusCode.OK, replaced.StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, after.StatusCode);
    }

    [Fact]
    public async Task CreateApp_SiteWithAPath_IsABadRequestThatSaysWhy()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var response = await admin.PostAsJsonAsync(
            "/api/v1/browser-apps",
            new
            {
                name = "VPower 2",
                service = "vpower-web",
                environment = "production",
                origins = new[] { "https://app.example.com/login" },
            });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("without a path", await response.Content.ReadAsStringAsync(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task UnknownBrowserPath_IsNotAnsweredWithTheApp()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var client = factory.CreateHttpsClient();

        using var response = await client.GetAsync(new Uri("/browser/v1/unknown", UriKind.Relative));

        Assert.NotEqual(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task PostMetrics_DeltasFromTwoVisitors_AddUpIntoTheAppsWebVitals()
    {
        // ADR 0042: each visitor sends what its page recorded since its last export; Veyra adds them up.
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        var app = await CreateAppAsync(factory);
        using var client = BrowserClient(factory, app.Secret, _site);

        using var first = await client.PostAsync(
            new Uri("/browser/v1/metrics", UriKind.Relative),
            Json(Vitals("1", "0", "0", "1")));
        using var second = await client.PostAsync(
            new Uri("/browser/v1/metrics", UriKind.Relative),
            Json(Vitals("0", "2", "1", "3")));

        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        Assert.Equal(HttpStatusCode.OK, second.StatusCode);
        using var admin = await SignInAsync(factory);
        var vitals = await WaitForVitalsAsync(admin, count: 4);
        var lcp = Assert.Single(vitals.App);
        Assert.Equal("LCP", lcp.Name);
        Assert.Equal("NeedsImprovement", lcp.Rating);
        Assert.Equal("/vehicles/{id}", Assert.Single(vitals.Pages).Page);
    }

    [Fact]
    public async Task PostMetrics_CumulativeHistogramsOfOnePage_CountOnlyWhatEachAdded()
    {
        // ADR 0087: the SDK's default is cumulative; Veyra turns each page's running totals into deltas.
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        var app = await CreateAppAsync(factory);
        using var client = BrowserClient(factory, app.Secret, _site);
        var start = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() * 1_000_000 - 60_000_000_000;

        using var first = await client.PostAsync(
            new Uri("/v1/metrics", UriKind.Relative),
            Json(Vitals("1", "0", "0", "1", temporality: 2, start: start)));
        using var second = await client.PostAsync(
            new Uri("/v1/metrics", UriKind.Relative),
            Json(Vitals("1", "1", "0", "2", temporality: 2, start: start)));

        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        Assert.DoesNotContain("rejectedDataPoints", await second.Content.ReadAsStringAsync(), StringComparison.Ordinal);
        using var admin = await SignInAsync(factory);
        var vitals = await WaitForVitalsAsync(admin, count: 2);
        Assert.Equal(2, Assert.Single(vitals.App).Count);
    }

    /// <summary>One LCP histogram point as the OpenTelemetry JavaScript exporter sends it: 1 is delta, 2 cumulative.</summary>
    private static string Vitals(
        string good,
        string middle,
        string poor,
        string count,
        int temporality = 1,
        long? start = null)
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() * 1_000_000;
        var from = start ?? now - 60_000_000_000;

        return $$$"""
            {"resourceMetrics":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"x"}}]},
             "scopeMetrics":[{"metrics":[{"name":"web_vitals.lcp","unit":"ms","histogram":{
              "aggregationTemporality":{{{temporality}}},
              "dataPoints":[{"startTimeUnixNano":"{{{from}}}","timeUnixNano":"{{{now}}}",
               "count":"{{{count}}}","sum":3000,"bucketCounts":["{{{good}}}","{{{middle}}}","{{{poor}}}","0"],
               "explicitBounds":[2500,4000,6000],
               "attributes":[{"key":"url.template","value":{"stringValue":"/vehicles/{id}"}}]}]}}]}]}]}
            """;
    }

    private static async Task<VitalsAnswer> WaitForVitalsAsync(HttpClient admin, int count)
    {
        for (var attempt = 0; attempt < 100; attempt++)
        {
            var vitals = (await admin.GetFromJsonAsync<VitalsAnswer>(
                "/api/v1/metrics/services/vpower-web/web-vitals?range=1h"))!;

            if (vitals.App.Count > 0 && vitals.App[0].Count >= count)
            {
                return vitals;
            }

            await Task.Delay(50);
        }

        throw new Xunit.Sdk.XunitException("The app's Web Vitals never counted the visitors' values.");
    }

    private static async Task<CreatedApp> CreateAppAsync(
        VeyraApiFactory factory,
        int? visitorLimit = null,
        string service = "vpower-web",
        string environment = "production",
        bool localDevelopment = false,
        bool another = false)
    {
        // The first app sets Veyra up; another signs in as the Admin that set it up.
        using var admin = another ? await SignInAsync(factory) : await factory.CreateAdminClientAsync();
        using var response = await admin.PostAsJsonAsync(
            "/api/v1/browser-apps",
            new
            {
                name = service,
                service,
                environment,
                origins = new[] { _site },
                visitorRecordsPerMinute = visitorLimit,
                allowLocalDevelopment = localDevelopment,
            });
        response.EnsureSuccessStatusCode();

        return (await response.Content.ReadFromJsonAsync<CreatedApp>())!;
    }

    private static async Task<ListedApp[]> ListAppsAsync(VeyraApiFactory factory)
    {
        using var admin = await SignInAsync(factory);

        return (await admin.GetFromJsonAsync<ListedApp[]>("/api/v1/browser-apps"))!;
    }

    private static Task<HttpClient> SignInAsync(VeyraApiFactory factory) =>
        factory.CreateSignedInClientAsync(VeyraApiFactory.AdminEmail, VeyraApiFactory.AdminPassword);

    private static HttpClient BrowserClient(VeyraApiFactory factory, string key, string? origin)
    {
        var client = factory.CreateHttpsClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", key);

        if (origin is not null)
        {
            client.DefaultRequestHeaders.Add("Origin", origin);
        }

        return client;
    }

    private static HttpRequestMessage Preflight(string path, string origin)
    {
        var request = new HttpRequestMessage(HttpMethod.Options, new Uri(path, UriKind.Relative));
        request.Headers.Add("Origin", origin);
        request.Headers.Add("Access-Control-Request-Method", "POST");
        request.Headers.Add("Access-Control-Request-Headers", "authorization, content-type");

        return request;
    }

    /// <summary>An OTLP/JSON logs request, as the OpenTelemetry JavaScript exporter sends it.</summary>
    private static string Logs(string body, string service = "vpower-web", string environment = "production") =>
        $$$"""
        {"resourceLogs":[{"resource":{"attributes":[
          {"key":"service.name","value":{"stringValue":"{{{service}}}"}},
          {"key":"deployment.environment.name","value":{"stringValue":"{{{environment}}}"}},
          {"key":"host.name","value":{"stringValue":"db-01"}}]},
         "scopeLogs":[{"logRecords":[{"timeUnixNano":"{{{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() * 1_000_000}}}",
          "severityNumber":17,"body":{"stringValue":"{{{body}}}"},
          "attributes":[
            {"key":"url.full","value":{"stringValue":"https://app.example.com/vehicles/42?driver=7"}},
            {"key":"enduser.id","value":{"stringValue":"42"}}]}]}]}]}
        """;

    private static StringContent Json(string json) => new(json, Encoding.UTF8, "application/json");

    private static string? Header(HttpResponseMessage response, string name) =>
        response.Headers.TryGetValues(name, out var values) ? string.Join(",", values) : null;

    private static async Task<LogRecord> WaitForAsync(VeyraApiFactory factory, string body)
    {
        var search = factory.Services.GetRequiredService<ILogSearch>();
        var window = new LogQuery(
            DateTimeOffset.UtcNow.AddYears(-1),
            DateTimeOffset.UtcNow.AddYears(1),
            null,
            null,
            null,
            null,
            100,
            null);

        for (var attempt = 0; attempt < 100; attempt++)
        {
            var page = await search.SearchAsync(window, CancellationToken.None);
            var match = page.Items.FirstOrDefault(item => item.Record.Body == body);

            if (match is not null)
            {
                return match.Record;
            }

            await Task.Delay(50);
        }

        throw new Xunit.Sdk.XunitException($"No stored record with body \"{body}\".");
    }

    private sealed record CreatedKey(string Secret);

    private sealed record AppSummary(Guid Id);

    private sealed record CreatedApp(AppSummary App, string Secret);

    private sealed record ListedApp(Guid Id, BrowserTrafficCounts LastHour, BrowserTrafficSeen Seen);

    private sealed record Vital(string Name, string? Rating, long Count);

    private sealed record VitalsPage(string Page);

    private sealed record VitalsAnswer(IReadOnlyList<Vital> App, IReadOnlyList<VitalsPage> Pages);
}
