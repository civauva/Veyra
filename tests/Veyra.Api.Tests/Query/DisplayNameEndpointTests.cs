using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Veyra.Testing;

namespace Veyra.Api.Tests.Query;

/// <summary>
/// Display names (ADR 0072): Admins set and clear them; everyone reads those of the things they see, and no others.
/// </summary>
[Collection(PostgresGroup.Name)]
public class DisplayNameEndpointTests(PostgresFixture postgres)
{
    private const string _password = "a long enough secret";

    [Fact]
    public async Task Put_Admin_SetsTheName_AndAnEmptyOneClearsIt()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var set = await PutAsync(admin, "database", "microsoft.sql_server sql-prod-01", "Orders database");
        var listed = await NamesAsync(admin);
        using var cleared = await PutAsync(admin, "database", "microsoft.sql_server sql-prod-01", "");

        Assert.Equal(HttpStatusCode.OK, set.StatusCode);
        Assert.Equal(["database microsoft.sql_server sql-prod-01 = Orders database"], listed);
        Assert.Equal(HttpStatusCode.NoContent, cleared.StatusCode);
        Assert.Empty(await NamesAsync(admin));
    }

    [Fact]
    public async Task Put_KindWithoutDisplayNames_IsRefused()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var check = await PutAsync(admin, "check", "home page", "Home");

        Assert.Equal(HttpStatusCode.BadRequest, check.StatusCode);
    }

    [Fact]
    public async Task Get_PersonWhoSeesOneHost_ListsOnlyItsName_AndMayNotSetOne()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        (await PutAsync(admin, "host", "web-01", "Web machine")).Dispose();
        (await PutAsync(admin, "service", "billing", "Billing")).Dispose();
        using var member = await MemberAsync(factory, admin, "host:production:web-01");

        var listed = await NamesAsync(member);
        using var refused = await PutAsync(member, "host", "web-01", "Mine");

        Assert.Equal(["host web-01 = Web machine"], listed);
        Assert.Equal(HttpStatusCode.Forbidden, refused.StatusCode);
    }

    private static Task<HttpResponseMessage> PutAsync(HttpClient client, string kind, string name, string displayName) =>
        client.PutAsJsonAsync("/api/v1/display-names", new { kind, name, displayName });

    private static async Task<string[]> NamesAsync(HttpClient client)
    {
        var answer = await client.GetFromJsonAsync<JsonElement>("/api/v1/display-names");

        return
        [
            .. answer.GetProperty("items").EnumerateArray().Select(item =>
                $"{item.GetProperty("kind").GetString()} {item.GetProperty("name").GetString()} = "
                + item.GetProperty("displayName").GetString()),
        ];
    }

    // A person in a team that sees one block in production, signed in.
    private static async Task<HttpClient> MemberAsync(VeyraApiFactory factory, HttpClient admin, string block)
    {
        using var team = await admin.PostAsJsonAsync(
            "/api/v1/teams",
            new
            {
                name = "Web",
                areas = new Dictionary<string, string> { ["metrics"] = "view" },
                simpleOnly = false,
                showSqlText = false,
                showLogBodies = false,
                showRequestDetails = false,
                environments = new[] { "production" },
                blocks = new[] { block },
            });
        team.EnsureSuccessStatusCode();
        var id = (await team.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;

        using var user = await admin.PostAsJsonAsync(
            "/api/v1/users",
            new
            {
                email = "sanja@example.com",
                displayName = "Sanja",
                role = "Editor",
                password = _password,
                teams = new[] { id },
            });
        user.EnsureSuccessStatusCode();

        return await factory.CreateSignedInClientAsync("sanja@example.com", _password);
    }
}
