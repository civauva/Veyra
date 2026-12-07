using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Veyra.Testing;

namespace Veyra.Api.Tests.Alerting;

/// <summary>
/// The API of ADR 0065: a channel's audience, areas, and quiet hours; a person's own emails; and what they follow.
/// </summary>
[Collection(PostgresGroup.Name)]
public class WhoHearsAnAlertEndpointTests(PostgresFixture postgres)
{
    private const string _password = "a long enough password";

    private const string _webhookUrl = "https://hooks.slack.com/services/T0A1/B0C2/secret-token";

    [Fact]
    public async Task Channels_TeamAreasAndQuietHours_AreAnsweredWithTheTeamsName()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var team = await TeamAsync(admin, "DBAs", ["database:production:microsoft.sql_server pg-main"]);

        using var created = await admin.PostAsJsonAsync(
            "/api/v1/notification-channels",
            Webhook(new
            {
                audience = new { team },
                areas = new[] { "Databases", "Jobs" },
                quietHours = new { from = "22:00", until = "07:00", timeZone = "Europe/Berlin", weekends = true },
            }));
        var list = await admin.GetFromJsonAsync<JsonElement>("/api/v1/notification-channels");

        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var channel = Assert.Single(list.GetProperty("channels").EnumerateArray());
        Assert.Equal(team, channel.GetProperty("audience").GetProperty("team").GetString());
        Assert.Equal("DBAs", channel.GetProperty("teamName").GetString());
        Assert.Equal(
            ["Databases", "Jobs"],
            channel.GetProperty("areas").EnumerateArray().Select(area => area.GetString()));
        var quiet = channel.GetProperty("quietHours");
        Assert.Equal(
            ("22:00", "07:00", "Europe/Berlin", true),
            (quiet.GetProperty("from").GetString(), quiet.GetProperty("until").GetString(),
                quiet.GetProperty("timeZone").GetString(), quiet.GetProperty("weekends").GetBoolean()));
        Assert.Equal(0, list.GetProperty("personalChannels").GetInt32());
    }

    [Fact]
    public async Task Channels_EveryoneWithNoChoices_AnswersNoTeamAllAreasAndNoQuietHours()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var created = await admin.PostAsJsonAsync("/api/v1/notification-channels", Webhook(new { }));
        var channel = await created.Content.ReadFromJsonAsync<JsonElement>();

        Assert.Equal(JsonValueKind.Null, channel.GetProperty("audience").GetProperty("team").ValueKind);
        Assert.Equal(JsonValueKind.Null, channel.GetProperty("teamName").ValueKind);
        Assert.Equal(0, channel.GetProperty("areas").GetArrayLength());
        Assert.Equal(JsonValueKind.Null, channel.GetProperty("quietHours").ValueKind);
    }

    [Theory]
    [InlineData("{\"audience\":{\"team\":\"0195a1b2-0000-7000-8000-000000000000\"}}", "No team")]
    [InlineData("{\"areas\":[\"Network\"]}", "not an area")]
    [InlineData(
        "{\"quietHours\":{\"from\":\"22:00\",\"until\":\"07:00\",\"timeZone\":\"Mars/Base\",\"weekends\":false}}",
        "time zone")]
    [InlineData(
        "{\"quietHours\":{\"from\":\"9pm\",\"until\":\"07:00\",\"timeZone\":\"UTC\",\"weekends\":false}}",
        "not a time")]
    public async Task Channels_BrokenChoice_IsABadRequest(string choices, string expected)
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var body = JsonSerializer.Deserialize<JsonElement>(choices);

        using var response = await admin.PostAsJsonAsync("/api/v1/notification-channels", Webhook(body));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains(expected, await response.Content.ReadAsStringAsync(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task AccountNotifications_BeforeTheFirstSave_AreTheDefaults()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        var mine = await admin.GetFromJsonAsync<JsonElement>("/api/v1/account/notifications");

        Assert.False(mine.GetProperty("enabled").GetBoolean());
        Assert.Equal("Following", mine.GetProperty("about").GetString());
        Assert.True(mine.GetProperty("sendCritical").GetBoolean());
        Assert.True(mine.GetProperty("sendWarning").GetBoolean());
        Assert.True(mine.GetProperty("sendResolved").GetBoolean());
        var quiet = mine.GetProperty("quietHours");
        Assert.Equal(
            ("22:00", "07:00", true),
            (quiet.GetProperty("from").GetString(), quiet.GetProperty("until").GetString(),
                quiet.GetProperty("weekends").GetBoolean()));
        Assert.False(quiet.TryGetProperty("timeZone", out _));
    }

    [Fact]
    public async Task AccountNotifications_Put_IsSavedCountedAndNotListed()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var choices = new
        {
            enabled = true,
            about = "Everything",
            sendCritical = true,
            sendWarning = false,
            sendResolved = false,
            quietHours = (object?)null,
        };

        using var saved = await admin.PutAsJsonAsync("/api/v1/account/notifications", choices);
        var mine = await admin.GetFromJsonAsync<JsonElement>("/api/v1/account/notifications");
        var list = await admin.GetFromJsonAsync<JsonElement>("/api/v1/notification-channels");

        Assert.Equal(HttpStatusCode.NoContent, saved.StatusCode);
        Assert.Equal(
            (true, "Everything", false, JsonValueKind.Null),
            (mine.GetProperty("enabled").GetBoolean(), mine.GetProperty("about").GetString(),
                mine.GetProperty("sendWarning").GetBoolean(), mine.GetProperty("quietHours").ValueKind));
        Assert.Equal(0, list.GetProperty("channels").GetArrayLength());
        Assert.Equal(1, list.GetProperty("personalChannels").GetInt32());
    }

    [Fact]
    public async Task AccountNotifications_NeitherCriticalNorWarning_IsABadRequest()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var response = await admin.PutAsJsonAsync(
            "/api/v1/account/notifications",
            new
            {
                enabled = true,
                about = "Following",
                sendCritical = false,
                sendWarning = false,
                sendResolved = true,
            });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Follows_PutTwiceThenDelete_AreIdempotentAndListedWithAnEmptyEnvironment()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var address = new Uri(
            "/api/v1/account/follows/container/-/web-01%2Fshop-api",
            UriKind.Relative);

        using var first = await admin.PutAsync(address, null);
        using var second = await admin.PutAsync(address, null);
        var follows = await admin.GetFromJsonAsync<JsonElement>("/api/v1/account/follows");
        using var removed = await admin.DeleteAsync(address);
        using var again = await admin.DeleteAsync(address);
        var after = await admin.GetFromJsonAsync<JsonElement>("/api/v1/account/follows");

        Assert.Equal(
            (HttpStatusCode.NoContent, HttpStatusCode.NoContent, HttpStatusCode.NoContent, HttpStatusCode.NoContent),
            (first.StatusCode, second.StatusCode, removed.StatusCode, again.StatusCode));
        var follow = Assert.Single(follows.EnumerateArray());
        Assert.Equal(
            ("container", string.Empty, "web-01/shop-api", "web-01/shop-api"),
            (follow.GetProperty("kind").GetString(), follow.GetProperty("environment").GetString(),
                follow.GetProperty("name").GetString(), follow.GetProperty("title").GetString()));
        Assert.Equal(0, after.GetArrayLength());
    }

    [Fact]
    public async Task Follows_Check_IsListedByItsIdWithTheChecksNameAsTitle()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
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
        var id = (await created.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString();

        using var followed = await admin.PutAsync(
            new Uri($"/api/v1/account/follows/check/production/{id}", UriKind.Relative),
            null);
        var follows = await admin.GetFromJsonAsync<JsonElement>("/api/v1/account/follows");

        Assert.Equal(HttpStatusCode.NoContent, followed.StatusCode);
        var follow = Assert.Single(follows.EnumerateArray());
        Assert.Equal(
            ("check", id, "Shop"),
            (follow.GetProperty("kind").GetString(), follow.GetProperty("name").GetString(),
                follow.GetProperty("title").GetString()));
    }

    [Fact]
    public async Task Follows_ThingThePersonCannotSee_IsNotFound()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var team = await TeamAsync(admin, "DBAs", ["database:production:microsoft.sql_server pg-main"]);
        using var person = await PersonAsync(factory, admin, team);

        using var hidden = await person.PutAsync(
            new Uri("/api/v1/account/follows/service/production/payments", UriKind.Relative),
            null);
        using var seen = await person.PutAsync(
            new Uri("/api/v1/account/follows/database/production/microsoft.sql_server%20pg-main", UriKind.Relative),
            null);

        Assert.Equal((HttpStatusCode.NotFound, HttpStatusCode.NoContent), (hidden.StatusCode, seen.StatusCode));
    }

    [Fact]
    public async Task Follows_KindThatIsNotAThing_IsABadRequest()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var response = await admin.PutAsync(
            new Uri("/api/v1/account/follows/job/production/nightly", UriKind.Relative),
            null);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Follows_Anonymous_IsUnauthorized()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var anonymous = factory.CreateHttpsClient();

        using var response = await anonymous.GetAsync(new Uri("/api/v1/account/follows", UriKind.Relative));

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    // A webhook channel with these choices of ADR 0065 merged in.
    private static Dictionary<string, object?> Webhook(object choices)
    {
        var channel = new Dictionary<string, object?>
        {
            ["name"] = "#dba",
            ["kind"] = "Webhook",
            ["enabled"] = true,
            ["sendCritical"] = true,
            ["sendWarning"] = true,
            ["sendResolved"] = true,
            ["webhookUrl"] = _webhookUrl,
        };

        foreach (var property in JsonSerializer.SerializeToElement(choices).EnumerateObject())
        {
            channel[property.Name] = property.Value;
        }

        return channel;
    }

    // A team with every monitoring area, seeing these blocks in production.
    private static async Task<string> TeamAsync(HttpClient admin, string name, string[] blocks)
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
                    ["alerts"] = "view",
                    ["issues"] = "view",
                    ["topology"] = "view",
                    ["data-flow"] = "view",
                },
                simpleOnly = false,
                showSqlText = true,
                showLogBodies = true,
                showRequestDetails = true,
                environments = new[] { "production" },
                blocks,
            });
        team.EnsureSuccessStatusCode();

        return (await team.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;
    }

    // A Viewer in one team, signed in.
    private static async Task<HttpClient> PersonAsync(VeyraApiFactory factory, HttpClient admin, string team)
    {
        using var user = await admin.PostAsJsonAsync(
            "/api/v1/users",
            new
            {
                email = "sanja@example.com",
                displayName = "Sanja",
                role = "Viewer",
                password = _password,
                teams = new[] { team },
            });
        user.EnsureSuccessStatusCode();

        return await factory.CreateSignedInClientAsync("sanja@example.com", _password);
    }
}
