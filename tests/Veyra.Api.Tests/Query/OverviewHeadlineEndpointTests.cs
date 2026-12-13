using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Veyra.Testing;

namespace Veyra.Api.Tests.Query;

/// <summary>
/// The opening of the Overview (ADR 0081): its one read, and the last look it counts the changes from, kept per person.
/// </summary>
[Collection(PostgresGroup.Name)]
public class OverviewHeadlineEndpointTests(PostgresFixture postgres)
{
    private const string _headline = "/api/v1/overview/headline";

    private const string _seen = "/api/v1/account/overview-seen";

    private const string _password = "correct-horse-battery";

    [Fact]
    public async Task GetHeadline_NothingWatched_SaysSoWithNoProblems()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        var headline = await admin.GetFromJsonAsync<JsonElement>($"{_headline}?view=advanced");

        Assert.Equal("ok", headline.GetProperty("verdict").GetProperty("level").GetString());
        Assert.Equal("Nothing is watched here yet.", headline.GetProperty("verdict").GetProperty("sentence").GetString());
        Assert.Equal(0, headline.GetProperty("problems").GetArrayLength());
        Assert.Equal(0, headline.GetProperty("rest").GetProperty("count").GetInt32());
        Assert.Equal(JsonValueKind.Array, headline.GetProperty("changes").ValueKind);
    }

    [Fact]
    public async Task GetHeadline_Simple_HasNoTimeline()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        var headline = await admin.GetFromJsonAsync<JsonElement>($"{_headline}?view=simple");

        Assert.Equal(JsonValueKind.Null, headline.GetProperty("changes").ValueKind);
    }

    [Fact]
    public async Task GetHeadline_UnknownView_IsRefused()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var response = await admin.GetAsync(new Uri($"{_headline}?view=fancy", UriKind.Relative));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task OverviewSeen_NeverLooked_IsNullThenTheMomentItWasMarked()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        var before = await admin.GetFromJsonAsync<JsonElement>(_seen);
        using var mark = await admin.PutAsync(new Uri(_seen, UriKind.Relative), null);
        var after = await admin.GetFromJsonAsync<JsonElement>(_seen);

        Assert.Equal(JsonValueKind.Null, before.GetProperty("seenAt").ValueKind);
        Assert.Equal(HttpStatusCode.NoContent, mark.StatusCode);
        Assert.InRange(
            after.GetProperty("seenAt").GetDateTimeOffset(),
            DateTimeOffset.UtcNow.AddMinutes(-1),
            DateTimeOffset.UtcNow.AddMinutes(1));
    }

    [Fact]
    public async Task GetHeadline_KeptToSimple_AskingAdvanced_GetsNoTimeline()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var ana = await PersonAsync(factory, admin, "ana@example.com");

        var headline = await ana.GetFromJsonAsync<JsonElement>($"{_headline}?view=advanced");

        Assert.Equal(JsonValueKind.Null, headline.GetProperty("changes").ValueKind);
    }

    [Fact]
    public async Task GetHeadline_Anonymous_IsRefused()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var anonymous = factory.CreateClient();

        using var response = await anonymous.GetAsync(new Uri(_headline, UriKind.Relative));

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    // A Viewer whose one team opens the Overview and keeps them to Simple.
    private static async Task<HttpClient> PersonAsync(VeyraApiFactory factory, HttpClient admin, string email)
    {
        using var team = await admin.PostAsJsonAsync(
            "/api/v1/teams",
            new
            {
                name = $"Team of {email}",
                areas = new { overview = "view" },
                simpleOnly = true,
                showSqlText = false,
                showLogBodies = true,
                showRequestDetails = false,
                environments = (string[]?)null,
                blocks = (string[]?)null,
            });
        team.EnsureSuccessStatusCode();
        var teamId = (await team.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString();

        using var created = await admin.PostAsJsonAsync(
            "/api/v1/users",
            new { email, displayName = email[..3], role = "Viewer", password = _password, teams = new[] { teamId } });
        created.EnsureSuccessStatusCode();

        return await factory.CreateSignedInClientAsync(email, _password);
    }
}
