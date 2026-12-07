using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Veyra.Testing;

namespace Veyra.Api.Tests.Query;

/// <summary>
/// Drop and keep rules over the API (ADR 0060, section 7), and the ingestion keys' minimum levels: Admins only.
/// </summary>
[Collection(PostgresGroup.Name)]
public class LogKeepingEndpointTests(PostgresFixture postgres)
{
    private const string _path = "/api/v1/log-keeping";

    private const string _password = "another long secret";

    [Fact]
    public async Task Put_Admin_SavesDropAndKeepRulesInOrder()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var drop = await admin.PutAsJsonAsync(
            $"{_path}/drop",
            new[]
            {
                new { query = "service:health-check", enabled = true },
                new { query = "level<info", enabled = false },
            });
        using var keep = await admin.PutAsJsonAsync(
            $"{_path}/keep",
            new[] { new { query = "level>=error", days = 90 } });
        var read = await admin.GetFromJsonAsync<JsonElement>(_path);

        Assert.Equal((HttpStatusCode.OK, HttpStatusCode.OK), (drop.StatusCode, keep.StatusCode));
        Assert.Equal(
            ["service:health-check", "level<info"],
            read.GetProperty("drop").EnumerateArray().Select(rule => rule.GetProperty("query").GetString()));
        var kept = Assert.Single(read.GetProperty("keep").EnumerateArray());
        Assert.Equal(90, kept.GetProperty("days").GetInt32());
        Assert.Equal((50, 20, 15, 400), (
            read.GetProperty("mostDropRules").GetInt32(),
            read.GetProperty("mostKeepRules").GetInt32(),
            read.GetProperty("fewestKeepDays").GetInt32(),
            read.GetProperty("mostKeepDays").GetInt32()));
    }

    [Fact]
    public async Task Put_RuleThatDoesNotParseOrKeepsTooLong_IsRefusedWithWhatIsWrong()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var broken = await admin.PutAsJsonAsync(
            $"{_path}/drop",
            new[] { new { query = "level>=", enabled = true } });
        using var tooLong = await admin.PutAsJsonAsync(
            $"{_path}/keep",
            new[] { new { query = "level>=error", days = 500 } });

        Assert.Equal((HttpStatusCode.BadRequest, HttpStatusCode.BadRequest), (broken.StatusCode, tooLong.StatusCode));
        Assert.Contains("does not parse", await broken.Content.ReadAsStringAsync(), StringComparison.Ordinal);
        Assert.Contains("15 to 400 days", await tooLong.Content.ReadAsStringAsync(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task MinimumLevel_Admin_IsSetOnTheKeyAndListed()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var create = await admin.PostAsJsonAsync("/api/v1/ingestion-keys", new { name = "web-01 collector" });
        var id = (await create.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();

        using var set = await admin.PutAsJsonAsync(
            $"/api/v1/ingestion-keys/{id}/minimum-level",
            new { level = "Warning" });
        using var missing = await admin.PutAsJsonAsync(
            $"/api/v1/ingestion-keys/{Guid.NewGuid()}/minimum-level",
            new { level = "Warning" });
        var listed = await admin.GetFromJsonAsync<JsonElement>("/api/v1/ingestion-keys");

        Assert.Equal((HttpStatusCode.NoContent, HttpStatusCode.NotFound), (set.StatusCode, missing.StatusCode));
        var key = listed.EnumerateArray().Single(item => item.GetProperty("id").GetGuid() == id);
        Assert.Equal("Warning", key.GetProperty("minimumLevel").GetString());
    }

    [Fact]
    public async Task LogKeeping_Viewer_CannotReadOrChangeIt()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var created = await admin.PostAsJsonAsync(
            "/api/v1/users",
            new
            {
                email = "ana@example.com",
                displayName = "Ana",
                role = "Viewer",
                password = _password,
                teams = new[] { VeyraApiFactory.EveryoneTeam },
            });
        created.EnsureSuccessStatusCode();
        using var viewer = await factory.CreateSignedInClientAsync("ana@example.com", _password);

        using var read = await viewer.GetAsync(new Uri(_path, UriKind.Relative));
        using var drop = await viewer.PutAsJsonAsync($"{_path}/drop", Array.Empty<object>());
        using var keep = await viewer.PutAsJsonAsync($"{_path}/keep", Array.Empty<object>());

        Assert.All(
            [read.StatusCode, drop.StatusCode, keep.StatusCode],
            status => Assert.Equal(HttpStatusCode.Forbidden, status));
    }
}
