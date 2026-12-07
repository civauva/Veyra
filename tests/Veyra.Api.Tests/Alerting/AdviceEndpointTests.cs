using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.NPlusOne;
using Veyra.Core.Advice;
using Veyra.Core.Alerts;
using Veyra.Core.Security;
using Veyra.Core.Traces;
using Veyra.Testing;

namespace Veyra.Api.Tests.Alerting;

/// <summary>
/// The one Advice list over the API (VEY-208, ADR 0067): its four sources in one order, its pages, and only what the
/// person's teams may see (ADR 0047).
/// </summary>
[Collection(PostgresGroup.Name)]
public class AdviceEndpointTests(PostgresFixture postgres)
{
    private const string _password = "a long enough secret";

    private const string _url = "/api/v1/advice";

    private static readonly string[] _impactOrder = ["SqlServer", "Tuning", "Alert", "NPlusOne"];

    [Fact]
    public async Task List_Admin_EverySourceWarningsFirstThenImpactThenNewest()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);

        var answer = await GetAsync(admin, _url);

        Assert.Equal(_impactOrder, Sources(answer));
        Assert.Equal(4, answer.GetProperty("total").GetInt32());
        Assert.Equal(JsonValueKind.Null, answer.GetProperty("nextCursor").ValueKind);

        var server = answer.GetProperty("rows")[0];
        Assert.Equal(
            ("database::microsoft.sql_server SQL-01", "database", "", "microsoft.sql_server SQL-01", "Warning"),
            (server.GetProperty("thing").GetString(),
                server.GetProperty("kind").GetString(),
                server.GetProperty("environment").GetString(),
                server.GetProperty("name").GetString(),
                server.GetProperty("severity").GetString()));
        Assert.Equal("/databases/microsoft.sql_server/SQL-01/server", server.GetProperty("link").GetString());

        var tuning = answer.GetProperty("rows")[1];
        Assert.Equal(0.3, tuning.GetProperty("impact").GetDouble(), 3);

        // Every thing has one row, so they come by name.
        Assert.Equal(
            [
                "database::microsoft.sql_server SQL-01",
                "database::microsoft.sql_server SQL-02",
                "service:production:shop-api",
                "host::web-01",
            ],
            Things(answer));
        Assert.All(
            answer.GetProperty("things").EnumerateArray(),
            thing => Assert.Equal(1, thing.GetProperty("count").GetInt32()));
    }

    [Fact]
    public async Task List_NewestAndSources_OrdersBySinceAndKeepsToTheSourcesAsked()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);

        var newest = await GetAsync(admin, $"{_url}?sort=newest");
        var two = await GetAsync(admin, $"{_url}?source=alert&source=sqlserver,tuning&source=");

        Assert.Equal(["Tuning", "Alert", "NPlusOne", "SqlServer"], Sources(newest));
        Assert.Equal(["SqlServer", "Tuning", "Alert"], Sources(two));
        Assert.Equal(3, two.GetProperty("total").GetInt32());
    }

    [Fact]
    public async Task List_Cursor_PagesThroughEveryRowOnce()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);

        var first = await GetAsync(admin, $"{_url}?limit=3");
        var cursor = first.GetProperty("nextCursor").GetString()!;
        var second = await GetAsync(admin, $"{_url}?limit=3&cursor={Uri.EscapeDataString(cursor)}");

        string[] paged = [.. Sources(first), .. Sources(second)];

        Assert.Equal(_impactOrder, paged);
        Assert.Equal(JsonValueKind.Null, second.GetProperty("nextCursor").ValueKind);
        Assert.Equal(4, second.GetProperty("total").GetInt32());
    }

    [Fact]
    public async Task List_Thing_ListsItsRowsAndStillCountsEveryThing()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);

        var answer = await GetAsync(
            admin,
            $"{_url}?thing={Uri.EscapeDataString("database::microsoft.sql_server SQL-01")}");
        var hosts = await GetAsync(admin, $"{_url}?kind=host");

        Assert.Equal(["SqlServer"], Sources(answer));
        Assert.Equal(1, answer.GetProperty("total").GetInt32());
        Assert.Equal(4, answer.GetProperty("things").GetArrayLength());
        Assert.Equal(["Alert"], Sources(hosts));
    }

    [Theory]
    [InlineData("?source=logs")]
    [InlineData("?kind=printer")]
    [InlineData("?thing=nonsense")]
    [InlineData("?sort=oldest")]
    [InlineData("?limit=0")]
    [InlineData("?limit=201")]
    [InlineData("?cursor=not-a-cursor")]
    public async Task List_InvalidParameters_Returns400(string query)
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var response = await admin.GetAsync(new Uri(_url + query, UriKind.Relative));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task List_CursorOfTheOtherSort_Returns400()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);
        var cursor = (await GetAsync(admin, $"{_url}?limit=1")).GetProperty("nextCursor").GetString()!;

        using var response = await admin.GetAsync(
            new Uri($"{_url}?sort=newest&cursor={Uri.EscapeDataString(cursor)}", UriKind.Relative));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task List_SignedOut_Returns401()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var client = factory.CreateHttpsClient();

        using var response = await client.GetAsync(new Uri(_url, UriKind.Relative));

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task List_TeamWithoutDatabasesOrTraces_SeesOnlyTheAlerts()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);
        using var member = await MemberAsync(
            factory,
            admin,
            new Dictionary<string, string> { ["alerts"] = "view", ["logs"] = "view" },
            environments: null,
            showSqlText: true);

        var answer = await GetAsync(member, _url);
        var asked = await GetAsync(member, $"{_url}?source=SqlServer");

        Assert.Equal(["Alert"], Sources(answer));
        Assert.Equal(["host::web-01"], Things(answer));
        Assert.Empty(Sources(asked));
        Assert.Equal(0, asked.GetProperty("total").GetInt32());
    }

    [Fact]
    public async Task List_TeamOfProduction_NeverHoldsStagingAndAsksForItAnswer404()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);
        using var member = await MemberAsync(factory, admin, Every(), ["production"], showSqlText: true);

        var answer = await GetAsync(member, _url);
        using var staging = await member.GetAsync(new Uri($"{_url}?environment=staging", UriKind.Relative));

        Assert.Equal(["SqlServer", "Alert", "NPlusOne"], Sources(answer));
        Assert.DoesNotContain("database::microsoft.sql_server SQL-02", Things(answer));
        Assert.Equal(HttpStatusCode.NotFound, staging.StatusCode);
    }

    [Fact]
    public async Task List_TeamThatHidesSqlText_NeverSeesTheStatement()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await SeedAsync(factory);
        using var member = await MemberAsync(factory, admin, Every(), environments: null, showSqlText: false);

        var answer = await GetAsync(member, $"{_url}?source=NPlusOne");
        var shown = await GetAsync(admin, $"{_url}?source=NPlusOne");

        var row = Assert.Single(answer.GetProperty("rows").EnumerateArray().ToList());
        Assert.DoesNotContain("secret", row.GetRawText(), StringComparison.Ordinal);
        Assert.Contains(SensitiveData.Hidden, row.GetProperty("why").GetString(), StringComparison.Ordinal);
        Assert.Contains(
            "SELECT secret",
            shown.GetProperty("rows")[0].GetProperty("why").GetString(),
            StringComparison.Ordinal);
    }

    // Four rows, one of each source: a warning of a SQL Server half an hour ago, a tuning fix of a staging server five
    // minutes ago with a third of its server's time, an advice alert ten minutes ago, and an N+1 twenty minutes ago.
    private static async Task SeedAsync(VeyraApiFactory factory)
    {
        var now = DateTimeOffset.UtcNow;
        var findings = factory.Services.GetRequiredService<IFindingWriter>();

        await findings.ReplaceAsync(
            new FindingSet(
                FindingSources.SqlServer,
                "production",
                AlertBlockKind.Database,
                "microsoft.sql_server SQL-01",
                now.AddMinutes(-30),
                [Finding("cpu", AlertSeverity.Warning, null, "/databases/microsoft.sql_server/SQL-01/server")]),
            CancellationToken.None);
        await findings.ReplaceAsync(
            new FindingSet(
                FindingSources.Tuning,
                "staging",
                AlertBlockKind.Database,
                "microsoft.sql_server SQL-02",
                now.AddMinutes(-5),
                [Finding("index", AlertSeverity.Advice, 0.3, "/databases/microsoft.sql_server/SQL-02/queries")]),
            CancellationToken.None);

        await factory.Services.GetRequiredService<AlertStore>().InsertAsync(
            new AlertState(
                Guid.CreateVersion7(),
                "disk-filling",
                "production",
                AlertSubject.Host("web-01", "/var"),
                AlertSeverity.Advice,
                0.8,
                0.8,
                0.9,
                TimeSpan.FromMinutes(5),
                now.AddMinutes(-10),
                now.AddMinutes(-10),
                null),
            CancellationToken.None);

        await factory.Services.GetRequiredService<NPlusOneFindingStore>().RecordAsync(
            "production",
            "shop-api",
            [
                new RouteCall(
                    "/orders",
                    "GET",
                    RouteCallKind.Database,
                    "SELECT secret FROM customers",
                    RouteRequests: 40,
                    Requests: 12,
                    Calls: 24 * 12,
                    MostPerRequest: 24,
                    Total: TimeSpan.FromSeconds(3),
                    P95: TimeSpan.FromMilliseconds(4)),
            ],
            now.AddMinutes(-20),
            CancellationToken.None);
    }

    private static FoundFinding Finding(string key, AlertSeverity severity, double? impact, string link) =>
        new(key, null, $"The {key} finding", "Why it matters.", "What to do.", null, severity, impact, link);

    private static Dictionary<string, string> Every() => new()
    {
        ["overview"] = "view",
        ["logs"] = "view",
        ["traces"] = "view",
        ["metrics"] = "view",
        ["databases"] = "view",
        ["jobs"] = "view",
        ["alerts"] = "view",
        ["issues"] = "view",
    };

    // A team with the given areas and environments, and a person in it.
    private static async Task<HttpClient> MemberAsync(
        VeyraApiFactory factory,
        HttpClient admin,
        Dictionary<string, string> areas,
        string[]? environments,
        bool showSqlText)
    {
        using var team = await admin.PostAsJsonAsync(
            "/api/v1/teams",
            new
            {
                name = "Advice readers",
                areas,
                simpleOnly = false,
                showSqlText,
                showLogBodies = true,
                showRequestDetails = true,
                environments,
                blocks = (string[]?)null,
            });
        team.EnsureSuccessStatusCode();
        var id = (await team.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString();

        using var user = await admin.PostAsJsonAsync(
            "/api/v1/users",
            new
            {
                email = "mila@example.com",
                displayName = "Mila",
                role = "Editor",
                password = _password,
                teams = new[] { id },
            });
        user.EnsureSuccessStatusCode();

        return await factory.CreateSignedInClientAsync("mila@example.com", _password);
    }

    private static string[] Sources(JsonElement answer) =>
        [.. answer.GetProperty("rows").EnumerateArray().Select(row => row.GetProperty("source").GetString()!)];

    private static string[] Things(JsonElement answer) =>
        [.. answer.GetProperty("things").EnumerateArray().Select(thing => thing.GetProperty("thing").GetString()!)];

    private static async Task<JsonElement> GetAsync(HttpClient client, string url)
    {
        using var response = await client.GetAsync(new Uri(url, UriKind.Relative));
        Assert.True(response.IsSuccessStatusCode, $"{url} answered {response.StatusCode}.");

        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }
}
