using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Veyra.Testing;

namespace Veyra.Api.Tests.Uptime;

/// <summary>The uptime checks' endpoints: reading, editing, access, and the audit trail (ADR 0049).</summary>
[Collection(PostgresGroup.Name)]
public class UptimeEndpointTests(PostgresFixture postgres)
{
    private const string _password = "a long enough secret";

    // The built-in team everyone had before teams; the migration opens the Uptime area to it.
    private const string _everyone = "00000000-0000-0000-0000-000000000001";

    private static object Http(string name = "Shop", string environment = "production") => new
    {
        environment,
        name,
        kind = "http",
        target = "http://127.0.0.1:9/health",
        intervalSeconds = 3600,
    };

    [Fact]
    public async Task Checks_AddChangePauseDelete_AreListedAndAudited()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var created = await admin.PostAsJsonAsync("/api/v1/uptime/checks", Http());
        var check = await created.Content.ReadFromJsonAsync<JsonElement>();
        var id = check.GetProperty("id").GetString();
        var list = await admin.GetFromJsonAsync<JsonElement>("/api/v1/uptime/checks");
        var detail = await admin.GetFromJsonAsync<JsonElement>($"/api/v1/uptime/checks/{id}");

        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        Assert.Equal("check:production/Shop", check.GetProperty("blockId").GetString());
        Assert.Equal("200-399", check.GetProperty("expectStatus").GetString());
        Assert.Single(list.GetProperty("checks").EnumerateArray());
        Assert.Equal(JsonValueKind.Array, detail.GetProperty("responseTimes").ValueKind);

        using var paused = await admin.PutAsJsonAsync(
            $"/api/v1/uptime/checks/{id}",
            new
            {
                environment = "production",
                name = "Shop",
                kind = "http",
                target = "http://127.0.0.1:9/health",
                intervalSeconds = 3600,
                enabled = false,
            });
        var pausedCheck = await paused.Content.ReadFromJsonAsync<JsonElement>();
        var pausedList = await admin.GetFromJsonAsync<JsonElement>("/api/v1/uptime/checks?state=paused");

        Assert.Equal("paused", pausedCheck.GetProperty("state").GetString());
        Assert.Equal(1, pausedList.GetProperty("paused").GetInt32());
        Assert.Single(pausedList.GetProperty("checks").EnumerateArray());

        using var deleted = await admin.DeleteAsync(new Uri($"/api/v1/uptime/checks/{id}", UriKind.Relative));
        using var gone = await admin.GetAsync(new Uri($"/api/v1/uptime/checks/{id}", UriKind.Relative));

        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, gone.StatusCode);

        var audit = await WaitForAuditAsync(admin, "veyra.uptime.check.deleted");
        Assert.Equal("check:production/Shop", audit.GetProperty("target").GetString());
        await WaitForAuditAsync(admin, "veyra.uptime.check.created");
        await WaitForAuditAsync(admin, "veyra.uptime.check.changed");
    }

    [Fact]
    public async Task Checks_ListWatchingAService_IsOnlyItsChecks()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        (await admin.PostAsJsonAsync(
            "/api/v1/uptime/checks",
            new
            {
                environment = "production",
                name = "Shop",
                kind = "http",
                target = "http://127.0.0.1:9/health",
                intervalSeconds = 3600,
                watches = new { kind = "service", name = "shop-api" },
            })).EnsureSuccessStatusCode();
        (await admin.PostAsJsonAsync("/api/v1/uptime/checks", Http("Blog"))).EnsureSuccessStatusCode();

        var list = await admin.GetFromJsonAsync<JsonElement>("/api/v1/uptime/checks?watches=service:Shop-API");
        using var wrong = await admin.GetAsync(new Uri("/api/v1/uptime/checks?watches=shop-api", UriKind.Relative));

        var shop = Assert.Single(list.GetProperty("checks").EnumerateArray());
        Assert.Equal("Shop", shop.GetProperty("name").GetString());
        Assert.Equal("service", shop.GetProperty("watches").GetProperty("kind").GetString());
        Assert.Equal("shop-api", shop.GetProperty("watches").GetProperty("name").GetString());
        Assert.Equal(HttpStatusCode.BadRequest, wrong.StatusCode);
    }

    [Fact]
    public async Task Create_FieldsNotValid_SaysWhichAndWhy()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var response = await admin.PostAsJsonAsync(
            "/api/v1/uptime/checks",
            new { environment = "production", name = "Db", kind = "tcp", target = "db-01" });
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.True(problem.GetProperty("errors").TryGetProperty("target", out _));
    }

    [Fact]
    public async Task Create_NameTakenInTheEnvironment_IsAConflict()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        (await admin.PostAsJsonAsync("/api/v1/uptime/checks", Http())).EnsureSuccessStatusCode();

        using var again = await admin.PostAsJsonAsync("/api/v1/uptime/checks", Http("shop"));

        Assert.Equal(HttpStatusCode.Conflict, again.StatusCode);
    }

    [Fact]
    public async Task Checks_EditorOfTheBuiltInTeam_AddsThemAndAViewTeamOnlyReads()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var readers = await CreateTeamAsync(admin, "Readers", new { uptime = "view" }, simpleOnly: false, null);
        await CreateUserAsync(admin, "ema@example.com", "Editor", [_everyone]);
        await CreateUserAsync(admin, "ivo@example.com", "Editor", [readers]);
        using var ema = await factory.CreateSignedInClientAsync("ema@example.com", _password);
        using var ivo = await factory.CreateSignedInClientAsync("ivo@example.com", _password);

        using var added = await ema.PostAsJsonAsync("/api/v1/uptime/checks", Http());
        using var refused = await ivo.PostAsJsonAsync("/api/v1/uptime/checks", Http("Blog"));
        using var read = await ivo.GetAsync(new Uri("/api/v1/uptime/checks", UriKind.Relative));

        Assert.Equal(HttpStatusCode.Created, added.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, refused.StatusCode);
        Assert.Equal(HttpStatusCode.OK, read.StatusCode);
    }

    [Fact]
    public async Task Checks_TeamOfAnotherEnvironmentOrKeptToSimple_SeesWhatItMay()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var created = await admin.PostAsJsonAsync("/api/v1/uptime/checks", Http());
        var id = (await created.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString();
        var staging = await CreateTeamAsync(admin, "Staging", new { uptime = "edit" }, simpleOnly: false, ["staging"]);
        var simple = await CreateTeamAsync(admin, "Simple", new { uptime = "view" }, simpleOnly: true, null);
        await CreateUserAsync(admin, "ana@example.com", "Editor", [staging]);
        await CreateUserAsync(admin, "ben@example.com", "Viewer", [simple]);
        using var ana = await factory.CreateSignedInClientAsync("ana@example.com", _password);
        using var ben = await factory.CreateSignedInClientAsync("ben@example.com", _password);

        var anaList = await ana.GetFromJsonAsync<JsonElement>("/api/v1/uptime/checks");
        using var anaCheck = await ana.GetAsync(new Uri($"/api/v1/uptime/checks/{id}", UriKind.Relative));
        using var anaAdds = await ana.PostAsJsonAsync("/api/v1/uptime/checks", Http("Shop", "production"));
        using var benCheck = await ben.GetAsync(new Uri($"/api/v1/uptime/checks/{id}", UriKind.Relative));
        using var benOutages = await ben.GetAsync(new Uri($"/api/v1/uptime/checks/{id}/outages", UriKind.Relative));

        Assert.Empty(anaList.GetProperty("checks").EnumerateArray());
        Assert.Equal(HttpStatusCode.NotFound, anaCheck.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, anaAdds.StatusCode);
        Assert.Equal(HttpStatusCode.OK, benCheck.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, benOutages.StatusCode);
    }

    private static async Task<string> CreateTeamAsync(
        HttpClient admin,
        string name,
        object areas,
        bool simpleOnly,
        string[]? environments)
    {
        using var response = await admin.PostAsJsonAsync(
            "/api/v1/teams",
            new
            {
                name,
                areas,
                simpleOnly,
                showSqlText = false,
                showLogBodies = true,
                showRequestDetails = false,
                environments,
                blocks = (string[]?)null,
            });
        response.EnsureSuccessStatusCode();

        return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;
    }

    private static async Task CreateUserAsync(HttpClient admin, string email, string role, string[] teams)
    {
        using var response = await admin.PostAsJsonAsync(
            "/api/v1/users",
            new { email, displayName = email, role, password = _password, teams });
        response.EnsureSuccessStatusCode();
    }

    // The audit writer chains in the background: wait for the record.
    private static async Task<JsonElement> WaitForAuditAsync(HttpClient reader, string action)
    {
        var deadline = DateTime.UtcNow + TimeSpan.FromSeconds(10);

        while (true)
        {
            var from = Uri.EscapeDataString(DateTimeOffset.UtcNow.AddDays(-1).ToString("O"));
            var page = await reader.GetFromJsonAsync<JsonElement>(
                $"/api/v1/audit?action={Uri.EscapeDataString(action)}&from={from}");
            var records = page.GetProperty("records").EnumerateArray().ToList();

            if (records.Count > 0)
            {
                return records[0];
            }

            Assert.True(DateTime.UtcNow < deadline, $"No {action} record arrived in time.");
            await Task.Delay(100);
        }
    }
}
