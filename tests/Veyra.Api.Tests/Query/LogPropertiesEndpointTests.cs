using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Veyra.Testing;

namespace Veyra.Api.Tests.Query;

/// <summary>
/// Indexed log properties over the API (ADR 0063): Veyra chooses them, and Admins pin a property so it is always
/// indexed or forbid one so it never is. Everyone who may open Settings reads the choice.
/// </summary>
[Collection(PostgresGroup.Name)]
public class LogPropertiesEndpointTests(PostgresFixture postgres)
{
    private const string _path = "/api/v1/log-properties";

    private const string _forbidden = "/api/v1/log-properties/forbidden";

    private const string _password = "another long secret";

    [Fact]
    public async Task PostAndDelete_Admin_PinAndUnpinAProperty()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var created = await admin.PostAsJsonAsync(_path, new { name = "Elapsed", kind = "Number" });
        var list = await admin.GetFromJsonAsync<JsonElement>(_path);
        using var removed = await admin.DeleteAsync(new Uri($"{_path}?name=Elapsed", UriKind.Relative));
        using var again = await admin.DeleteAsync(new Uri($"{_path}?name=Elapsed", UriKind.Relative));

        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        Assert.Equal(
            (5, 10),
            (list.GetProperty("budget").GetInt32(), list.GetProperty("most").GetInt32()));
        var listed = Assert.Single(list.GetProperty("items").EnumerateArray());
        Assert.Equal(
            ("Elapsed", "Number", true),
            (listed.GetProperty("name").GetString(), listed.GetProperty("kind").GetString(),
                listed.GetProperty("pinned").GetBoolean()));
        Assert.True(listed.GetProperty("days").GetInt32() > 0);
        Assert.Empty(list.GetProperty("candidates").EnumerateArray());
        Assert.Equal((HttpStatusCode.NoContent, HttpStatusCode.NotFound), (removed.StatusCode, again.StatusCode));
    }

    [Fact]
    public async Task Post_BadNameOrTwice_IsRefusedWithWhatToDo()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var first = await admin.PostAsJsonAsync(_path, new { name = "Tenant", kind = "Text" });

        using var broken = await admin.PostAsJsonAsync(_path, new { name = "it's", kind = "Text" });
        using var twice = await admin.PostAsJsonAsync(_path, new { name = "Tenant", kind = "Number" });

        Assert.Equal(HttpStatusCode.BadRequest, broken.StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, twice.StatusCode);
        Assert.Contains("unpin it first", await twice.Content.ReadAsStringAsync(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task Forbid_PinnedProperty_StopsIndexingItUntilAllowed()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var pinned = await admin.PostAsJsonAsync(_path, new { name = "user.email", kind = "Text" });

        using var forbidden = await admin.PostAsJsonAsync(_forbidden, new { name = "user.email" });
        using var twice = await admin.PostAsJsonAsync(_forbidden, new { name = "user.email" });
        var list = await admin.GetFromJsonAsync<JsonElement>(_path);
        using var allowed = await admin.DeleteAsync(new Uri($"{_forbidden}?name=user.email", UriKind.Relative));
        using var again = await admin.DeleteAsync(new Uri($"{_forbidden}?name=user.email", UriKind.Relative));

        Assert.Equal(
            (HttpStatusCode.Created, HttpStatusCode.Conflict),
            (forbidden.StatusCode, twice.StatusCode));
        Assert.Empty(list.GetProperty("items").EnumerateArray());
        var listed = Assert.Single(list.GetProperty("forbidden").EnumerateArray());
        Assert.Equal("user.email", listed.GetProperty("name").GetString());
        Assert.Equal((HttpStatusCode.NoContent, HttpStatusCode.NotFound), (allowed.StatusCode, again.StatusCode));
    }

    [Fact]
    public async Task LogProperties_Viewer_CannotChangeThem()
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

        using var post = await viewer.PostAsJsonAsync(_path, new { name = "Tenant", kind = "Text" });
        using var delete = await viewer.DeleteAsync(new Uri($"{_path}?name=Tenant", UriKind.Relative));
        using var forbid = await viewer.PostAsJsonAsync(_forbidden, new { name = "Tenant" });
        using var allow = await viewer.DeleteAsync(new Uri($"{_forbidden}?name=Tenant", UriKind.Relative));

        Assert.All(
            [post.StatusCode, delete.StatusCode, forbid.StatusCode, allow.StatusCode],
            status => Assert.Equal(HttpStatusCode.Forbidden, status));
    }
}
