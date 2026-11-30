using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Veyra.Testing;

namespace Veyra.Api.Tests.Query;

/// <summary>Code sources and the code around a frame over the API (ADR 0034).</summary>
[Collection(PostgresGroup.Name)]
public class CodeSourcesEndpointTests(PostgresFixture postgres)
{
    private const string _path = "/api/v1/code-sources";

    private const string _password = "another long secret";

    [Fact]
    public async Task PostCodeSource_Admin_IsStoredAndListedWithoutItsToken()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var created = await admin.PostAsJsonAsync(_path, Source(token: "ghp_secret"));
        var body = await created.Content.ReadAsStringAsync();
        var list = await admin.GetFromJsonAsync<JsonElement>(_path);

        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        Assert.DoesNotContain("ghp_secret", body, StringComparison.Ordinal);
        var listed = Assert.Single(list.GetProperty("items").EnumerateArray());
        Assert.Equal(
            ("shop-api", "GitHub", "shop/api", "main", true),
            (listed.GetProperty("service").GetString(),
                listed.GetProperty("provider").GetString(),
                listed.GetProperty("repository").GetString(),
                listed.GetProperty("branch").GetString(),
                listed.GetProperty("hasToken").GetBoolean()));
        Assert.False(listed.TryGetProperty("token", out _));
        Assert.False(listed.TryGetProperty("tokenProtected", out _));
    }

    [Fact]
    public async Task CodeSources_PersonWithoutTheSettingsArea_NeitherReadsNorChanges()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var viewer = await ViewerAsync(factory, admin);
        using var added = await admin.PostAsJsonAsync(_path, Source());
        var id = (await added.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();

        using var list = await viewer.GetAsync(new Uri(_path, UriKind.Relative));
        using var post = await viewer.PostAsJsonAsync(_path, Source() with { Service = "billing" });
        using var put = await viewer.PutAsJsonAsync($"{_path}/{id}", Source());
        using var delete = await viewer.DeleteAsync(new Uri($"{_path}/{id}", UriKind.Relative));

        Assert.Equal(
            (HttpStatusCode.Forbidden, HttpStatusCode.Forbidden, HttpStatusCode.Forbidden, HttpStatusCode.Forbidden),
            (list.StatusCode, post.StatusCode, put.StatusCode, delete.StatusCode));
    }

    [Fact]
    public async Task CodeSources_BrokenRuleAndSecondSourceOfAService_AreRefused()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var first = await admin.PostAsJsonAsync(_path, Source());

        using var broken = await admin.PostAsJsonAsync(_path, Source() with { Provider = "AzureDevOps" });
        using var twice = await admin.PostAsJsonAsync(_path, Source());

        Assert.Equal(HttpStatusCode.BadRequest, broken.StatusCode);
        Assert.Contains(
            "organization/project/repository",
            await broken.Content.ReadAsStringAsync(),
            StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.Conflict, twice.StatusCode);
    }

    [Fact]
    public async Task PutAndDelete_CodeSource_ChangeAndRemoveIt()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var added = await admin.PostAsJsonAsync(_path, Source(token: "ghp_secret"));
        var id = (await added.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();

        using var changed = await admin.PutAsJsonAsync($"{_path}/{id}", Source() with { Branch = "develop" });
        var body = await changed.Content.ReadFromJsonAsync<JsonElement>();
        using var removed = await admin.DeleteAsync(new Uri($"{_path}/{id}", UriKind.Relative));
        using var again = await admin.DeleteAsync(new Uri($"{_path}/{id}", UriKind.Relative));

        Assert.Equal(
            ("develop", true),
            (body.GetProperty("branch").GetString(), body.GetProperty("hasToken").GetBoolean()));
        Assert.Equal((HttpStatusCode.NoContent, HttpStatusCode.NotFound), (removed.StatusCode, again.StatusCode));
    }

    [Fact]
    public async Task GetCode_ServiceWithoutCodeSource_IsNotFoundWithWhatToDo()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var viewer = await ViewerAsync(factory, admin);

        using var response = await viewer.GetAsync(
            new Uri("/api/v1/code?service=billing&file=src%2FA.cs&line=3", UriKind.Relative));
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal("NoSource", problem.GetProperty("outcome").GetString());
        Assert.Contains("Code sources", problem.GetProperty("title").GetString(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task GetCode_FrameOutsideThePrefix_IsABadRequest()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var added = await admin.PostAsJsonAsync(_path, Source());

        using var response = await admin.GetAsync(
            new Uri("/api/v1/code?service=shop-api&file=C%3A%5COther%5CA.cs&line=3", UriKind.Relative));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task ParseLogQuery_Stack_IsAStackTerm()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        var parse = await admin.GetFromJsonAsync<JsonElement>(
            $"/api/v1/logs/parse?q={Uri.EscapeDataString("stack:\"Settings.cs:line 161\"")}");

        var term = Assert.Single(parse.GetProperty("terms").EnumerateArray());
        Assert.Equal(
            ("stack", "Settings.cs:line 161"),
            (term.GetProperty("field").GetString(), term.GetProperty("value").GetString()));
    }

    private static SourceBody Source(string? token = null) =>
        new("shop-api", "GitHub", null, "shop/api", "main", "D:\\Build\\", "", token);

    private static async Task<HttpClient> ViewerAsync(VeyraApiFactory factory, HttpClient admin)
    {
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

        return await factory.CreateSignedInClientAsync("ana@example.com", _password);
    }

    /// <summary>A code source as the Settings screen sends it; the API reads its names in camel case.</summary>
    private sealed record SourceBody(
        string Service,
        string Provider,
        string? ServerUrl,
        string Repository,
        string Branch,
        string TracePrefix,
        string RepositoryFolder,
        string? Token);
}
