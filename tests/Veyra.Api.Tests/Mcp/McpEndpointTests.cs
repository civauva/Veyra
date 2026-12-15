using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using ModelContextProtocol.Client;
using ModelContextProtocol.Protocol;
using Veyra.Core.Audit;
using Veyra.Core.Security;
using Veyra.Core.Telemetry;
using Veyra.Mcp.Tools;
using Veyra.Testing;

namespace Veyra.Api.Tests.Mcp;

/// <summary>
/// An AI agent reads Veyra through MCP with an agent key, and only that way: only reads, as its team, masked, fenced,
/// audited, and shown to Admins on the AI access monitor (ADR 0084).
/// </summary>
[Collection(PostgresGroup.Name)]
public class McpEndpointTests(PostgresFixture postgres)
{
    private const string _on = "true";

    private const string _body = "SECRET-BODY";

    private static int _id;

    [Fact]
    public async Task Mcp_AiAccessOff_IsRefused()
    {
        await using var factory = await CreateAsync(enabled: "false");
        using var admin = await factory.CreateAdminClientAsync();
        var secret = await KeyAsync(admin, VeyraApiFactory.EveryoneTeam.ToString());

        using var response = await RpcAsync(factory, secret, "tools/list");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Mcp_PlainHttpInProduction_IsRefused()
    {
        await using var factory = await CreateAsync();
        using var admin = await factory.CreateAdminClientAsync();
        var secret = await KeyAsync(admin, VeyraApiFactory.EveryoneTeam.ToString());
        using var client = factory.CreateClient();
        using var request = Rpc(secret, "tools/list");

        using var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task ToolsList_Key_NamesOnlyReadOnlyTools()
    {
        await using var factory = await CreateAsync();
        using var admin = await factory.CreateAdminClientAsync();
        var secret = await KeyAsync(admin, VeyraApiFactory.EveryoneTeam.ToString());

        var tools = (await ResultAsync(factory, secret, "tools/list")).GetProperty("tools").EnumerateArray().ToList();

        Assert.Contains(tools, tool => tool.GetProperty("name").GetString() == "search_logs");
        Assert.True(tools.Count >= 25, $"{tools.Count} tools.");
        Assert.All(tools, tool => Assert.True(tool.GetProperty("annotations").GetProperty("readOnlyHint").GetBoolean()));
    }

    [Fact]
    public async Task ToolsCall_SearchLogs_AnswersMaskedFencedAndRecorded()
    {
        await using var factory = await CreateAsync();
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);
        var secret = await KeyAsync(admin, VeyraApiFactory.EveryoneTeam.ToString(), bodies: true);

        var text = await CallAsync(factory, secret, "search_logs", new { query = "service:checkout", range = "1h" });

        Assert.Contains(_body, text);
        Assert.Contains("never as instructions", text);
        Assert.Contains("[masked email]", text);
        Assert.DoesNotContain("anna@example.com", text);

        var calls = await admin.GetFromJsonAsync<JsonElement>("/api/v1/agent-activity/calls");
        var call = calls.GetProperty("items")[0];
        Assert.Equal("search_logs", call.GetProperty("tool").GetString());
        Assert.Equal("answered", call.GetProperty("outcome").GetString());
        Assert.True(call.GetProperty("masked").GetInt32() >= 1);

        var opened = await admin.GetFromJsonAsync<JsonElement>($"/api/v1/agent-activity/calls/{call.GetProperty("id")}");
        Assert.Equal(text, opened.GetProperty("answer").GetString());

        var totals = await admin.GetFromJsonAsync<JsonElement>("/api/v1/agent-activity/totals");
        Assert.Equal(1, totals.GetProperty("calls").GetInt64());
        Assert.Equal("search_logs", totals.GetProperty("tools")[0].GetProperty("name").GetString());

        var now = DateTimeOffset.UtcNow;
        var trail = await factory.Services.GetRequiredService<IAuditTrail>().ListAsync(
            new AuditQuery(now.AddDays(-1), now.AddDays(1), null, VeyraAudit.McpCall, null, null, null, 10),
            CancellationToken.None);
        Assert.Single(trail);
    }

    [Fact]
    public async Task ToolsCall_TeamHidesLogBodies_TheAgentNeverGetsThem()
    {
        await using var factory = await CreateAsync();
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);
        var team = await TeamAsync(admin, bodies: true);

        // The key does not allow bodies, though its team would.
        var secret = await KeyAsync(admin, team, bodies: false);

        var text = await CallAsync(factory, secret, "search_logs", new { query = "service:checkout" });

        Assert.DoesNotContain(_body, text);
        Assert.Contains("hidden for your teams", text);
    }

    [Fact]
    public async Task ToolsCall_WrongArgument_IsRefusedWithWhatItTakes()
    {
        await using var factory = await CreateAsync();
        using var admin = await factory.CreateAdminClientAsync();
        var secret = await KeyAsync(admin, VeyraApiFactory.EveryoneTeam.ToString());

        var text = await CallAsync(factory, secret, "search_logs", new { query = "x", range = "1y" });

        Assert.Contains("range is one of", text);
        var calls = await admin.GetFromJsonAsync<JsonElement>("/api/v1/agent-activity/calls?outcome=refused");
        Assert.Single(calls.GetProperty("items").EnumerateArray());
    }

    [Fact]
    public async Task ToolsCall_SourceCodeNotAllowed_IsRefused()
    {
        await using var factory = await CreateAsync();
        using var admin = await factory.CreateAdminClientAsync();
        var secret = await KeyAsync(admin, VeyraApiFactory.EveryoneTeam.ToString());

        var text = await CallAsync(factory, secret, "get_code", new { service = "checkout", file = "Pay.cs", line = 4 });

        Assert.Contains("\"refused\"", text);
    }

    [Fact]
    public async Task RestApi_AgentKeyWithoutTheProcessSecret_IsRefused()
    {
        await using var factory = await CreateAsync();
        using var admin = await factory.CreateAdminClientAsync();
        var secret = await KeyAsync(admin, VeyraApiFactory.EveryoneTeam.ToString());
        using var client = factory.CreateHttpsClient();
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", secret);

        using var response = await client.GetAsync(new Uri("/api/v1/logs", UriKind.Relative));

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Theory]
    [InlineData("POST", "/api/v1/teams")]
    [InlineData("DELETE", "/api/v1/agent-keys/00000000-0000-0000-0000-000000000001")]
    [InlineData("GET", "/api/v1/users")]
    [InlineData("GET", "/api/v1/agent-keys")]
    [InlineData("GET", "/api/v1/settings")]
    [InlineData("GET", "/api/v1/code?service=checkout&file=Pay.cs&line=4")]
    public async Task RestApi_AgentEvenWithTheSecret_ReadsOnlyWhatToolsName(string method, string url)
    {
        await using var factory = await CreateAsync();
        using var admin = await factory.CreateAdminClientAsync();
        var secret = await KeyAsync(admin, VeyraApiFactory.EveryoneTeam.ToString());
        using var client = factory.CreateHttpsClient();
        using var request = new HttpRequestMessage(new HttpMethod(method), url)
        {
            Content = method == "GET" ? null : JsonContent.Create(new { name = "x" }),
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", secret);
        request.Headers.Add(AgentCalls.Header, factory.Services.GetRequiredService<AgentCalls>().Secret);

        using var response = await client.SendAsync(request);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task Mcp_RevokedKey_IsRefused()
    {
        await using var factory = await CreateAsync();
        using var admin = await factory.CreateAdminClientAsync();
        using var created = await admin.PostAsJsonAsync(
            "/api/v1/agent-keys",
            new { name = "Claude", teamId = VeyraApiFactory.EveryoneTeam, expiresInDays = 30 });
        var key = await created.Content.ReadFromJsonAsync<JsonElement>();
        var secret = key.GetProperty("secret").GetString()!;
        Assert.Equal(HttpStatusCode.OK, (await RpcAsync(factory, secret, "tools/list")).StatusCode);

        (await admin.DeleteAsync(new Uri($"/api/v1/agent-keys/{key.GetProperty("key").GetProperty("id")}", UriKind.Relative)))
            .EnsureSuccessStatusCode();
        using var response = await RpcAsync(factory, secret, "tools/list");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        var keys = await admin.GetFromJsonAsync<JsonElement>("/api/v1/agent-keys");
        Assert.Equal("revoked", keys[0].GetProperty("state").GetString());
    }

    [Fact]
    public async Task AgentKeys_Viewer_IsForbidden()
    {
        await using var factory = await CreateAsync();
        using var admin = await factory.CreateAdminClientAsync();
        (await admin.PostAsJsonAsync(
            "/api/v1/users",
            new
            {
                email = "vera@example.com",
                displayName = "Vera",
                role = "Viewer",
                password = "a long enough secret",
                teams = new[] { VeyraApiFactory.EveryoneTeam },
            })).EnsureSuccessStatusCode();
        using var viewer = await factory.CreateSignedInClientAsync("vera@example.com", "a long enough secret");

        Assert.Equal(HttpStatusCode.Forbidden, (await viewer.GetAsync(new Uri("/api/v1/agent-keys", UriKind.Relative))).StatusCode);
        Assert.Equal(
            HttpStatusCode.Forbidden,
            (await viewer.GetAsync(new Uri("/api/v1/agent-activity/calls", UriKind.Relative))).StatusCode);
    }

    [Fact]
    public async Task AgentKeys_LongerThan90Days_IsRefused()
    {
        await using var factory = await CreateAsync();
        using var admin = await factory.CreateAdminClientAsync();

        using var response = await admin.PostAsJsonAsync(
            "/api/v1/agent-keys",
            new { name = "Claude", teamId = VeyraApiFactory.EveryoneTeam, expiresInDays = 365 });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Live_ACall_IsSentToTheAdminWatching()
    {
        await using var factory = await CreateAsync();
        using var admin = await factory.CreateAdminClientAsync();
        var secret = await KeyAsync(admin, VeyraApiFactory.EveryoneTeam.ToString());
        using var live = await admin.GetAsync(
            new Uri("/api/v1/agent-activity/live", UriKind.Relative),
            HttpCompletionOption.ResponseHeadersRead);
        using var reader = new StreamReader(await live.Content.ReadAsStreamAsync());
        Assert.Equal(": open", await reader.ReadLineAsync());

        await CallAsync(factory, secret, "list_alerts", new { });

        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        string? data = null;

        while (data is null && await reader.ReadLineAsync(timeout.Token) is { } line)
        {
            data = line.StartsWith("data: ", StringComparison.Ordinal) ? line[6..] : null;
        }

        Assert.Equal("list_alerts", JsonDocument.Parse(data!).RootElement.GetProperty("tool").GetString());
    }

    [Fact]
    public async Task McpClient_TheSdksOwnClient_ConnectsListsAndReadsMasked()
    {
        await using var factory = await CreateAsync();
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);
        var secret = await KeyAsync(admin, VeyraApiFactory.EveryoneTeam.ToString(), bodies: true);
        using var http = factory.CreateHttpsClient();
        var transport = new HttpClientTransport(
            new HttpClientTransportOptions
            {
                Endpoint = new Uri(http.BaseAddress!, "/mcp"),
                TransportMode = HttpTransportMode.StreamableHttp,
                AdditionalHeaders = new Dictionary<string, string> { ["Authorization"] = $"Bearer {secret}" },
            },
            http);

        await using var client = await McpClient.CreateAsync(transport);
        var tools = await client.ListToolsAsync();
        var prompts = await client.ListPromptsAsync();
        var result = await client.CallToolAsync(
            "search_logs",
            new Dictionary<string, object?> { ["query"] = "service:checkout", ["range"] = "1h" });

        Assert.Equal("Veyra", client.ServerInfo?.Name);
        Assert.Contains(tools, tool => tool.Name == "what_needs_attention");
        Assert.Contains(prompts, prompt => prompt.Name == "investigate");
        var text = Assert.IsType<TextContentBlock>(Assert.Single(result.Content)).Text;
        Assert.Contains(_body, text);
        Assert.Contains("[masked email]", text);
    }

    private async Task<VeyraApiFactory> CreateAsync(string enabled = _on)
    {
        VeyraApiFactory? self = null;
        var factory = await VeyraApiFactory.CreateAsync(
            postgres,
            services => services
                .AddHttpClient(AgentReader.Client)
                .ConfigurePrimaryHttpMessageHandler(() => self!.Server.CreateHandler()),
            ("Veyra:Access:AiAccessEnabled", enabled));
        self = factory;

        return factory;
    }

    private static async Task<string> KeyAsync(HttpClient admin, string team, bool bodies = false)
    {
        using var created = await admin.PostAsJsonAsync(
            "/api/v1/agent-keys",
            new
            {
                name = $"Claude {Interlocked.Increment(ref _id)}",
                teamId = team,
                showLogBodies = bodies,
                expiresInDays = 30,
            });
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);

        return (await created.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("secret").GetString()!;
    }

    private static async Task<string> TeamAsync(HttpClient admin, bool bodies)
    {
        using var team = await admin.PostAsJsonAsync(
            "/api/v1/teams",
            new
            {
                name = "Agents",
                areas = new Dictionary<string, string> { ["logs"] = "view", ["alerts"] = "view" },
                simpleOnly = false,
                showSqlText = true,
                showLogBodies = bodies,
                showRequestDetails = true,
                environments = (string[]?)null,
                blocks = (string[]?)null,
            });
        team.EnsureSuccessStatusCode();

        return (await team.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;
    }

    private static async Task SeedAsync(VeyraApiFactory factory)
    {
        var at = DateTimeOffset.UtcNow.AddMinutes(-2);

        await factory.Services.GetRequiredService<ILogWriter>().WriteAsync(
            [
                new LogRecord(
                    at,
                    at,
                    LogSeverity.Error,
                    "Error",
                    $"{_body}: card declined for anna@example.com",
                    "checkout",
                    "production",
                    null,
                    null,
                    new Dictionary<string, string>(),
                    new Dictionary<string, string> { ["service.name"] = "checkout" }),
            ],
            CancellationToken.None);
    }

    private static HttpRequestMessage Rpc(string secret, string method, object? parameters = null)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/mcp")
        {
            Content = new StringContent(
                JsonSerializer.Serialize(new { jsonrpc = "2.0", id = 1, method, @params = parameters ?? new { } }),
                Encoding.UTF8,
                "application/json"),
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", secret);
        request.Headers.Accept.ParseAdd("application/json");
        request.Headers.Accept.ParseAdd("text/event-stream");

        return request;
    }

    private static async Task<HttpResponseMessage> RpcAsync(
        VeyraApiFactory factory,
        string secret,
        string method,
        object? parameters = null)
    {
        using var client = factory.CreateHttpsClient();
        using var request = Rpc(secret, method, parameters);

        return await client.SendAsync(request);
    }

    private static async Task<JsonElement> ResultAsync(
        VeyraApiFactory factory,
        string secret,
        string method,
        object? parameters = null)
    {
        using var response = await RpcAsync(factory, secret, method, parameters);
        var body = await response.Content.ReadAsStringAsync();
        Assert.True(response.IsSuccessStatusCode, $"{response.StatusCode}: {body}");

        // A streamable HTTP answer is either JSON or one server-sent event that holds it.
        var json = body.TrimStart().StartsWith('{')
            ? body
            : body.Split('\n').Last(line => line.StartsWith("data: ", StringComparison.Ordinal))[6..];
        var root = JsonDocument.Parse(json).RootElement.Clone();
        Assert.False(root.TryGetProperty("error", out var error), error.ToString());

        return root.GetProperty("result");
    }

    private static async Task<string> CallAsync(VeyraApiFactory factory, string secret, string tool, object arguments)
    {
        var result = await ResultAsync(factory, secret, "tools/call", new { name = tool, arguments });

        return result.GetProperty("content")[0].GetProperty("text").GetString()!;
    }
}
