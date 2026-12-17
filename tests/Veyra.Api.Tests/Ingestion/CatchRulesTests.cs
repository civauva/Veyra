using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Veyra.Testing;

namespace Veyra.Api.Tests.Ingestion;

/// <summary>
/// Catch rules and the rate per action end to end (ADR 0086): a person makes a rule on a browser app's page, and the
/// app's pages read which clicks to trace from <c>/browser/v1/config</c>.
/// </summary>
[Collection(PostgresGroup.Name)]
public class CatchRulesTests(PostgresFixture postgres)
{
    private const string _site = "https://shop.example.com";

    [Fact]
    public async Task TraceMe_ServesItsCodeHashToTheAppsPages()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var key = await CreateAppAsync(admin);

        using var made = await admin.PostAsJsonAsync(
            "/api/v1/traces/catch-rules",
            new { service = "shop-web", environment = "production", onlyMine = true, minutes = 30 });
        var created = await made.Content.ReadFromJsonAsync<JsonElement>();
        var link = created.GetProperty("link").GetString()!;
        var code = Uri.UnescapeDataString(link[(link.IndexOf("veyra-catch=", StringComparison.Ordinal) + 12)..]);

        using var browser = BrowserClient(factory, key);
        using var answer = await browser.GetAsync(new Uri("/browser/v1/config", UriKind.Relative));
        var config = await answer.Content.ReadFromJsonAsync<JsonElement>();
        var rule = Assert.Single(config.GetProperty("rules").EnumerateArray());

        Assert.Equal(HttpStatusCode.Created, made.StatusCode);
        Assert.StartsWith($"{_site}/?veyra-catch=", link, StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.OK, answer.StatusCode);
        Assert.Equal(_site, answer.Headers.GetValues("Access-Control-Allow-Origin").Single());
        Assert.Equal(Hash(code), rule.GetProperty("codeHash").GetString());
        Assert.Equal(0.1, config.GetProperty("defaultRate").GetDouble(), 6);
        Assert.Equal(60, config.GetProperty("refreshSeconds").GetInt32());

        // The code is shown once: the list keeps only who made the rule and what it catches.
        var listed = await admin.GetFromJsonAsync<JsonElement>(
            "/api/v1/traces/catch-rules?service=shop-web&environment=production");
        Assert.DoesNotContain(code, listed.GetRawText(), StringComparison.Ordinal);
        Assert.True(listed.GetProperty("browserApp").GetBoolean());
        Assert.Equal(1, listed.GetProperty("active").GetInt32());
    }

    [Fact]
    public async Task StoppedRule_IsNoLongerServed()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var key = await CreateAppAsync(admin);
        using var made = await admin.PostAsJsonAsync(
            "/api/v1/traces/catch-rules",
            new { service = "shop-web", environment = "production", action = "Save order", maxTraces = 20 });
        var id = (await made.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("rule").GetProperty("id").GetGuid();

        using var stopped = await admin.PostAsync(
            new Uri($"/api/v1/traces/catch-rules/{id}/stop?service=shop-web&environment=production", UriKind.Relative),
            null);

        using var browser = BrowserClient(factory, key);
        var config = await browser.GetFromJsonAsync<JsonElement>("/browser/v1/config");
        Assert.Equal(HttpStatusCode.OK, stopped.StatusCode);
        Assert.Empty(config.GetProperty("rules").EnumerateArray());
    }

    [Fact]
    public async Task Rule_OnAServiceThatIsNoBrowserApp_IsNotFound()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var made = await admin.PostAsJsonAsync(
            "/api/v1/traces/catch-rules",
            new { service = "shop-api", environment = "production", onlyMine = true });
        var listed = await admin.GetFromJsonAsync<JsonElement>(
            "/api/v1/traces/catch-rules?service=shop-api&environment=production");

        Assert.Equal(HttpStatusCode.NotFound, made.StatusCode);
        Assert.False(listed.GetProperty("browserApp").GetBoolean());
    }

    [Fact]
    public async Task EleventhActiveRule_IsAConflictThatSaysWhy()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await CreateAppAsync(admin);

        for (var index = 0; index < 10; index++)
        {
            using var made = await admin.PostAsJsonAsync(
                "/api/v1/traces/catch-rules",
                new { service = "shop-web", environment = "production" });
            made.EnsureSuccessStatusCode();
        }

        using var eleventh = await admin.PostAsJsonAsync(
            "/api/v1/traces/catch-rules",
            new { service = "shop-web", environment = "production" });
        var problem = await eleventh.Content.ReadFromJsonAsync<JsonElement>();

        Assert.Equal(HttpStatusCode.Conflict, eleventh.StatusCode);
        Assert.Contains("Stop one first", problem.GetProperty("title").GetString(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task SampledClick_GivesItsActionARateOfItsOwn()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var key = await CreateAppAsync(admin);
        using var browser = BrowserClient(factory, key);
        var start = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() * 1_000_000;
        var click = $$$"""
            {"resourceSpans":[{"resource":{"attributes":[
              {"key":"telemetry.sdk.language","value":{"stringValue":"webjs"}}]},
             "scopeSpans":[{"spans":[{
              "traceId":"5b8efff798038103d269b633813fc60c","spanId":"eee19b7ec3c1b174","name":"Save order","kind":1,
              "startTimeUnixNano":"{{{start}}}","endTimeUnixNano":"{{{start + 900_000_000}}}",
              "attributes":[
                {"key":"veyra.action","value":{"stringValue":"Save order"}},
                {"key":"veyra.sample.reason","value":{"stringValue":"rate"}},
                {"key":"veyra.sample.rate","value":{"doubleValue":0.5}}]}]}]}]}
            """;

        using var sent = await browser.PostAsync(
            new Uri("/browser/v1/traces", UriKind.Relative),
            new StringContent(click, Encoding.UTF8, "application/json"));
        var config = await browser.GetFromJsonAsync<JsonElement>("/browser/v1/config");

        // One click kept at 50% stands for two; a rare action is traced every time.
        Assert.Equal(HttpStatusCode.OK, sent.StatusCode);
        Assert.Equal(1, config.GetProperty("rates").GetProperty("Save order").GetDouble(), 6);
    }

    [Fact]
    public async Task FixedRate_IsServedForEveryAction()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var key = await CreateAppAsync(admin, traceRatePercent: 2.5);

        using var browser = BrowserClient(factory, key);
        var config = await browser.GetFromJsonAsync<JsonElement>("/browser/v1/config");

        Assert.Equal(0.025, config.GetProperty("defaultRate").GetDouble(), 6);
    }

    [Fact]
    public async Task Config_OnTheAddressEverySenderUses_IsServedToo()
    {
        // ADR 0087: a page that knows only Veyra's address reads its clicks at /v1/config.
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var key = await CreateAppAsync(admin, traceRatePercent: 2.5);
        using var client = factory.CreateHttpsClient();
        using var preflight = new HttpRequestMessage(HttpMethod.Options, new Uri("/v1/config", UriKind.Relative));
        preflight.Headers.Add("Origin", _site);
        preflight.Headers.Add("Access-Control-Request-Method", "GET");

        using var browser = BrowserClient(factory, key);
        var config = await browser.GetFromJsonAsync<JsonElement>("/v1/config");
        using var allowed = await client.SendAsync(preflight);

        Assert.Equal(0.025, config.GetProperty("defaultRate").GetDouble(), 6);
        Assert.Equal(HttpStatusCode.NoContent, allowed.StatusCode);
    }

    [Fact]
    public async Task Config_FromAnotherSite_IsForbidden_AndItsPreflightAllowsGet()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var key = await CreateAppAsync(admin);
        using var other = BrowserClient(factory, key, "https://evil.example.net");
        using var client = factory.CreateHttpsClient();
        using var preflight = new HttpRequestMessage(HttpMethod.Options, new Uri("/browser/v1/config", UriKind.Relative));
        preflight.Headers.Add("Origin", _site);
        preflight.Headers.Add("Access-Control-Request-Method", "GET");

        using var refused = await other.GetAsync(new Uri("/browser/v1/config", UriKind.Relative));
        using var allowed = await client.SendAsync(preflight);

        Assert.Equal(HttpStatusCode.Forbidden, refused.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, allowed.StatusCode);
        Assert.Equal("GET", allowed.Headers.GetValues("Access-Control-Allow-Methods").Single());
    }

    private static string Hash(string code) =>
        Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(code)));

    private static async Task<string> CreateAppAsync(HttpClient admin, double? traceRatePercent = null)
    {
        using var response = await admin.PostAsJsonAsync(
            "/api/v1/browser-apps",
            new
            {
                name = "Shop",
                service = "shop-web",
                environment = "production",
                origins = new[] { _site },
                traceRatePercent,
            });
        response.EnsureSuccessStatusCode();

        return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("secret").GetString()!;
    }

    private static HttpClient BrowserClient(VeyraApiFactory factory, string key, string origin = _site)
    {
        var client = factory.CreateHttpsClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", key);
        client.DefaultRequestHeaders.Add("Origin", origin);

        return client;
    }
}
