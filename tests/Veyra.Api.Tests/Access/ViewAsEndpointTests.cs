using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Veyra.Testing;

namespace Veyra.Api.Tests.Access;

/// <summary>An Admin previews exactly what a person sees, read-only (VEY-134, ADR 0047).</summary>
[Collection(PostgresGroup.Name)]
public class ViewAsEndpointTests(PostgresFixture postgres)
{
    private const string _password = "a long enough secret";

    [Fact]
    public async Task ViewAs_AdminPreviewsAPerson_SeesTheirAccessChangesNothingAndEndsIt()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var support = await CreateTeamAsync(admin, "Support", new { logs = "view" });
        var luka = await CreateAsync(admin, "luka@example.com", "Editor", [support]);

        using var started = await admin.PostAsync(new Uri($"/api/v1/session/view-as/{luka}", UriKind.Relative), null);
        var session = await admin.GetFromJsonAsync<JsonElement>("/api/v1/session");
        using var logs = await admin.GetAsync(new Uri("/api/v1/logs", UriKind.Relative));
        using var traces = await admin.GetAsync(new Uri("/api/v1/traces", UriKind.Relative));
        using var change = await admin.PostAsJsonAsync("/api/v1/teams", new { name = "During preview" });
        using var ended = await admin.DeleteAsync(new Uri("/api/v1/session/view-as", UriKind.Relative));
        using var tracesAfter = await admin.GetAsync(new Uri("/api/v1/traces", UriKind.Relative));

        Assert.Equal(HttpStatusCode.OK, started.StatusCode);
        Assert.Equal("luka@example.com", session.GetProperty("email").GetString());
        Assert.Equal("Root", session.GetProperty("previewBy").GetProperty("displayName").GetString());
        Assert.Equal(
            (HttpStatusCode.OK, HttpStatusCode.Forbidden, HttpStatusCode.Forbidden),
            (logs.StatusCode, traces.StatusCode, change.StatusCode));
        Assert.Contains("read-only", await change.Content.ReadAsStringAsync(), StringComparison.Ordinal);
        Assert.Equal((HttpStatusCode.NoContent, HttpStatusCode.OK), (ended.StatusCode, tracesAfter.StatusCode));
    }

    [Fact]
    public async Task ViewAs_NotAnAdmin_IsForbidden()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var ana = await CreateAsync(admin, "ana@example.com", "Editor", [VeyraApiFactory.EveryoneTeam.ToString()]);
        await CreateAsync(admin, "ivan@example.com", "Viewer", [VeyraApiFactory.EveryoneTeam.ToString()]);
        using var ivan = await factory.CreateSignedInClientAsync("ivan@example.com", _password);

        using var response = await ivan.PostAsync(new Uri($"/api/v1/session/view-as/{ana}", UriKind.Relative), null);

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    private static async Task<string> CreateTeamAsync(HttpClient admin, string name, object areas)
    {
        using var response = await admin.PostAsJsonAsync("/api/v1/teams", new { name, areas });
        response.EnsureSuccessStatusCode();

        return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;
    }

    private static async Task<string> CreateAsync(HttpClient admin, string email, string role, string[] teams)
    {
        using var response = await admin.PostAsJsonAsync(
            "/api/v1/users",
            new { email, displayName = email, role, password = _password, teams });
        response.EnsureSuccessStatusCode();

        return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString()!;
    }
}
