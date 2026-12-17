using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Veyra.Testing;

namespace Veyra.Api.Tests.Access;

/// <summary>
/// The Front ends page in Inventory (ADR 0087): everyone who sees metrics reads the front ends their teams see, never a
/// key or a limit; only Admins add and change them.
/// </summary>
[Collection(PostgresGroup.Name)]
public class FrontEndsEndpointTests(PostgresFixture postgres)
{
    private const string _password = "a long enough secret";

    [Fact]
    public async Task List_PersonWhoSeesProduction_ReadsOnlyProductionFrontEnds()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await AddAsync(admin, "Shop web app", "shop-web", "production", local: false);
        await AddAsync(admin, "VP@Malac", "vp-malac", "Development", local: true);
        using var person = await PersonAsync(factory, admin, ["production"]);

        var listed = await person.GetFromJsonAsync<JsonElement>("/api/v1/front-ends");

        var only = Assert.Single(listed.EnumerateArray());
        Assert.Equal("shop-web", only.GetProperty("service").GetString());
        Assert.False(only.TryGetProperty("visitorRecordsPerMinute", out _));
        Assert.False(only.TryGetProperty("displayPrefix", out _));
        Assert.Equal(JsonValueKind.Null, only.GetProperty("seen").GetProperty("takenAt").ValueKind);
    }

    [Fact]
    public async Task List_Admin_ReadsEveryFrontEndWithWhereItRuns()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await AddAsync(admin, "Shop web app", "shop-web", "production", local: false);
        await AddAsync(admin, "VP@Malac", "vp-malac", "Development", local: true);

        var listed = await admin.GetFromJsonAsync<JsonElement>("/api/v1/front-ends");

        Assert.Equal(2, listed.GetArrayLength());
        var local = listed.EnumerateArray().Single(app => app.GetProperty("service").GetString() == "vp-malac");
        Assert.True(local.GetProperty("allowLocalDevelopment").GetBoolean());
        Assert.Empty(local.GetProperty("origins").EnumerateArray());
    }

    [Fact]
    public async Task List_PersonWithoutMetrics_IsRefused()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var person = await PersonAsync(factory, admin, null, metrics: false);

        using var response = await person.GetAsync("/api/v1/front-ends");

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    private static async Task AddAsync(HttpClient admin, string name, string service, string environment, bool local)
    {
        using var response = await admin.PostAsJsonAsync(
            "/api/v1/browser-apps",
            new
            {
                name,
                service,
                environment,
                origins = local ? Array.Empty<string>() : ["https://shop.example.com"],
                allowLocalDevelopment = local,
            });
        response.EnsureSuccessStatusCode();
    }

    // A person in a team with these environments (null for every one), signed in.
    private static async Task<HttpClient> PersonAsync(
        VeyraApiFactory factory,
        HttpClient admin,
        string[]? environments,
        bool metrics = true)
    {
        using var team = await admin.PostAsJsonAsync(
            "/api/v1/teams",
            new
            {
                name = "Shop",
                areas = new Dictionary<string, string>
                {
                    ["overview"] = "view",
                    ["metrics"] = metrics ? "view" : "none",
                },
                simpleOnly = false,
                showSqlText = false,
                showLogBodies = false,
                showRequestDetails = false,
                environments,
                blocks = (string[]?)null,
            });
        team.EnsureSuccessStatusCode();
        var id = (await team.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;

        using var user = await admin.PostAsJsonAsync(
            "/api/v1/users",
            new
            {
                email = "sanja@example.com",
                displayName = "Sanja",
                role = "Viewer",
                password = _password,
                teams = new[] { id },
            });
        user.EnsureSuccessStatusCode();

        return await factory.CreateSignedInClientAsync("sanja@example.com", _password);
    }
}
