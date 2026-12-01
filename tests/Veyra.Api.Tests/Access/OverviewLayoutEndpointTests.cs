using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Veyra.Testing;

namespace Veyra.Api.Tests.Access;

/// <summary>Overview layouts over the API (ADR 0046): each person's own board, and the default an Admin sets.</summary>
[Collection(PostgresGroup.Name)]
public class OverviewLayoutEndpointTests(PostgresFixture postgres)
{
    private const string _path = "/api/v1/overview/layout";

    private const string _password = "another long secret";

    private static readonly Placed[] _mine = [new("figures", "medium"), new("activity", "wide")];

    [Fact]
    public async Task GetLayout_Anonymous_ReturnsUnauthorized()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var anonymous = factory.CreateHttpsClient();

        using var response = await anonymous.GetAsync(new Uri(_path, UriKind.Relative));

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task GetLayout_NothingSaved_IsVeyrasBoardWithTheCatalogue()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        var layout = await admin.GetFromJsonAsync<Layout>(_path);

        Assert.Equal("veyra", layout!.Source);
        Assert.Equal(12, layout.Tiles.Count);
        Assert.Equal(new Placed("figures", "full"), layout.Tiles[0]);
        Assert.Equal(16, layout.Most);
        var activity = Assert.Single(layout.Catalog, tile => tile.Id == "activity");
        Assert.Equal(["small", "medium", "wide", "full", "large"], activity.Sizes);
        Assert.False(activity.AdvancedOnly);
        Assert.True(Assert.Single(layout.Catalog, tile => tile.Id == "collectors").AdvancedOnly);
        Assert.Equal(
            ["full", "medium", "wide", "large", "fullTall"],
            Assert.Single(layout.Catalog, tile => tile.Id == "topology").Sizes);
        Assert.Equal(
            ["quarter", "third", "half", "twoThirds", "threeQuarters", "page"],
            activity.Heights);
        Assert.Empty(Assert.Single(layout.Catalog, tile => tile.Id == "figures").Heights);
    }

    [Fact]
    public async Task PutLayout_TilesWithHeights_KeepsEachHeight()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        Placed[] board = [new("figures", "full"), new("needs", "tall", "page"), new("activity", "wide", "half")];

        using var saved = await admin.PutAsJsonAsync(_path, new { tiles = board });
        var layout = await admin.GetFromJsonAsync<Layout>(_path);

        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        Assert.Equal(board, layout!.Tiles);
    }

    [Fact]
    public async Task PutLayout_HeightNotOffered_IsAProblem()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        Placed[] board = [new("figures", "full", "half")];

        using var saved = await admin.PutAsJsonAsync(_path, new { tiles = board });

        Assert.Equal(HttpStatusCode.BadRequest, saved.StatusCode);
        Assert.Equal("application/problem+json", saved.Content.Headers.ContentType?.MediaType);
    }

    [Fact]
    public async Task PutLayout_Viewer_IsTheirsAndOthersKeepVeyrasBoard()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var ana = await PersonAsync(factory, admin, "ana@example.com", "Viewer");

        using var saved = await ana.PutAsJsonAsync(_path, new { tiles = _mine });
        var hers = await ana.GetFromJsonAsync<Layout>(_path);
        var others = await admin.GetFromJsonAsync<Layout>(_path);

        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        Assert.Equal("own", hers!.Source);
        Assert.Equal(_mine, hers.Tiles);
        Assert.Equal("veyra", others!.Source);
    }

    [Theory]
    [InlineData("weather", "small")]
    [InlineData("figures", "small")]
    public async Task PutLayout_TileOrSizeNotOffered_IsAProblem(string tile, string size)
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var saved = await admin.PutAsJsonAsync(_path, new { tiles = new[] { new Placed(tile, size) } });
        var layout = await admin.GetFromJsonAsync<Layout>(_path);

        Assert.Equal(HttpStatusCode.BadRequest, saved.StatusCode);
        Assert.Equal("application/problem+json", saved.Content.Headers.ContentType?.MediaType);
        Assert.Equal("veyra", layout!.Source);
    }

    [Fact]
    public async Task PutLayout_NoTiles_IsAProblem()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var saved = await admin.PutAsJsonAsync(_path, new { tiles = Array.Empty<Placed>() });

        Assert.Equal(HttpStatusCode.BadRequest, saved.StatusCode);
    }

    [Fact]
    public async Task DeleteLayout_AfterSaving_ReturnsToTheDefault()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var saved = await admin.PutAsJsonAsync(_path, new { tiles = _mine });

        using var deleted = await admin.DeleteAsync(new Uri(_path, UriKind.Relative));
        var layout = await admin.GetFromJsonAsync<Layout>(_path);

        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        Assert.Equal("veyra", layout!.Source);
    }

    [Fact]
    public async Task PutDefault_Admin_IsEveryonesWithoutTheirOwnAndKeptInTheHistory()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var ana = await PersonAsync(factory, admin, "ana@example.com", "Editor");
        using var ben = await PersonAsync(factory, admin, "ben@example.com", "Viewer");
        using var own = await ben.PutAsJsonAsync(_path, new { tiles = new[] { new Placed("needs", "tall") } });

        using var saved = await admin.PutAsJsonAsync($"{_path}/default", new { tiles = _mine });
        var hers = await ana.GetFromJsonAsync<Layout>(_path);
        var his = await ben.GetFromJsonAsync<Layout>(_path);
        var history = await admin.GetFromJsonAsync<History>("/api/v1/settings/history?section=Appearance");

        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        Assert.Equal("default", hers!.Source);
        Assert.Equal(_mine, hers.Tiles);
        Assert.Equal("own", his!.Source);
        var change = Assert.Single(history!.Changes);
        Assert.Equal(("Overview", "Default Overview board", "Changed"), (change.Subject, change.Key, change.Kind));
        Assert.Equal(["figures", "activity"], change.Fields);
    }

    [Fact]
    public async Task PutDefault_Editor_IsForbidden()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var ana = await PersonAsync(factory, admin, "ana@example.com", "Editor");

        using var saved = await ana.PutAsJsonAsync($"{_path}/default", new { tiles = _mine });
        using var deleted = await ana.DeleteAsync(new Uri($"{_path}/default", UriKind.Relative));

        Assert.Equal((HttpStatusCode.Forbidden, HttpStatusCode.Forbidden), (saved.StatusCode, deleted.StatusCode));
    }

    [Fact]
    public async Task DeleteDefault_Admin_ReturnsEveryoneToVeyrasBoard()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var saved = await admin.PutAsJsonAsync($"{_path}/default", new { tiles = _mine });

        using var deleted = await admin.DeleteAsync(new Uri($"{_path}/default", UriKind.Relative));
        var layout = await admin.GetFromJsonAsync<Layout>(_path);
        var history = await admin.GetFromJsonAsync<History>("/api/v1/settings/history?section=Appearance");

        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        Assert.Equal("veyra", layout!.Source);
        Assert.Equal(["Reset", "Changed"], history!.Changes.Select(change => change.Kind));
    }

    [Fact]
    public async Task GetLayout_TilesWhoseAreaIsClosed_AreLeftOut()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var ana = await PersonAsync(factory, admin, "ana@example.com", "Viewer");

        var layout = await ana.GetFromJsonAsync<Layout>(_path);

        Assert.Equal("veyra", layout!.Source);
        Assert.DoesNotContain(
            layout.Tiles,
            tile => tile.Tile is "applications" or "infrastructure" or "topology" or "dataFlow");
        Assert.DoesNotContain(layout.Catalog, kind => kind.Id is "applications" or "topology");
        Assert.Contains(layout.Tiles, tile => tile.Tile == "collectors");
    }

    [Fact]
    public async Task GetLayout_KeptToSimple_LeavesOutEveryAdvancedTile()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var ana = await PersonAsync(
            factory,
            admin,
            "ana@example.com",
            "Viewer",
            new { overview = "view", metrics = "view", topology = "view" },
            simpleOnly: true);

        var layout = await ana.GetFromJsonAsync<Layout>(_path);

        Assert.Equal(
            ["figures", "needs", "activity", "applications", "infrastructure", "databases", "pipelines"],
            layout!.Tiles.Select(tile => tile.Tile));
    }

    [Fact]
    public async Task PutLayout_TileWhoseAreaIsClosed_IsAProblem()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var ana = await PersonAsync(factory, admin, "ana@example.com", "Viewer");

        using var saved = await ana.PutAsJsonAsync(
            _path,
            new { tiles = new[] { new Placed("figures", "full"), new Placed("topology", "large") } });

        Assert.Equal(HttpStatusCode.BadRequest, saved.StatusCode);
        Assert.Equal("application/problem+json", saved.Content.Headers.ContentType?.MediaType);
    }

    [Fact]
    public async Task GetLayout_OverviewClosed_IsForbidden()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var ana = await PersonAsync(factory, admin, "ana@example.com", "Viewer", new { logs = "view" });

        using var read = await ana.GetAsync(new Uri(_path, UriKind.Relative));

        Assert.Equal(HttpStatusCode.Forbidden, read.StatusCode);
    }

    [Fact]
    public async Task GetLayout_StoredTileNoLongerKnown_IsLeftOut()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var saved = await admin.PutAsJsonAsync(_path, new { tiles = _mine });
        var dataSource = factory.Services.GetRequiredService<NpgsqlDataSource>();
        await using (var command = dataSource.CreateCommand(
            """
            UPDATE access.overview_layout
            SET tiles = '[{"tile":"weather","size":"small"},{"tile":"activity","size":"wide"}]'::jsonb
            """))
        {
            await command.ExecuteNonQueryAsync();
        }

        var layout = await admin.GetFromJsonAsync<Layout>(_path);

        Assert.Equal("own", layout!.Source);
        Assert.Equal([new Placed("activity", "wide")], layout.Tiles);
    }

    // A person in a team of their own (ADR 0047), with the Overview open unless the areas say otherwise.
    private static async Task<HttpClient> PersonAsync(
        VeyraApiFactory factory,
        HttpClient admin,
        string email,
        string role,
        object? areas = null,
        bool simpleOnly = false)
    {
        using var team = await admin.PostAsJsonAsync(
            "/api/v1/teams",
            new
            {
                name = $"Team of {email}",
                areas = areas ?? new { overview = "view" },
                simpleOnly,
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
            new { email, displayName = email[..3], role, password = _password, teams = new[] { teamId } });
        created.EnsureSuccessStatusCode();

        return await factory.CreateSignedInClientAsync(email, _password);
    }

    private sealed record Placed(string Tile, string Size, string? Height = null);

    private sealed record Kind(string Id, List<string> Sizes, bool AdvancedOnly, List<string> Heights);

    private sealed record Layout(List<Placed> Tiles, string Source, List<Kind> Catalog, int Most);

    private sealed record History(List<HistoryChange> Changes);

    private sealed record HistoryChange(string Key, string Kind, string? Subject, List<string> Fields);
}
