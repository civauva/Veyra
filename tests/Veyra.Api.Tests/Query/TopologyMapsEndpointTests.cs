using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Veyra.Testing;

namespace Veyra.Api.Tests.Query;

/// <summary>
/// Topology maps (ADR 0078): designed maps apart from the dependency map, made from the catalog once, saved whole with
/// a version, added to from the dependency map, every change in the audit trail, and changed only with Edit.
/// </summary>
[Collection(PostgresGroup.Name)]
public class TopologyMapsEndpointTests(PostgresFixture postgres)
{
    private const string _path = "/api/v1/topology/maps";

    private const string _password = "a-long-test-password-1";

    [Fact]
    public async Task List_CatalogKeptOnTheDependencyMap_BecomesTheFirstMapOnce()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var catalog = await admin.PutAsJsonAsync(
            "/api/v1/topology/catalog",
            new
            {
                version = 0,
                systems = new[] { new { id = "shop", name = "Shop", criticality = (string?)null } },
                nodes = new[] { new { id = "service:production:orders-api", system = "shop", criticality = "critical", pinned = (object?)null, hidden = false } },
                edges = Array.Empty<object>(),
            });
        catalog.EnsureSuccessStatusCode();

        var first = await admin.GetFromJsonAsync<JsonElement>(_path);
        var map = Assert.Single(first.EnumerateArray());
        Assert.Equal(("Topology", 1, 1, 1), (map.GetProperty("name").GetString(), map.GetProperty("zones").GetInt32(), map.GetProperty("blocks").GetInt32(), map.GetProperty("linked").GetInt32()));

        // Deleted, it is not made again.
        using var deleted = await admin.DeleteAsync(new Uri($"{_path}/{map.GetProperty("id").GetString()}", UriKind.Relative));
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        Assert.Empty((await admin.GetFromJsonAsync<JsonElement>(_path)).EnumerateArray());
    }

    [Fact]
    public async Task CreateAndSave_FromTheVersionRead_KeepsTheMapWholeAndRefusesAnOlderVersion()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var created = await admin.PostAsJsonAsync(_path, new { name = "Production platform" });
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var map = await created.Content.ReadFromJsonAsync<JsonElement>();
        var id = map.GetProperty("id").GetString();
        var version = map.GetProperty("version").GetInt64();

        var edited = Map(id!, version);
        using var saved = await admin.PutAsJsonAsync($"{_path}/{id}", edited);
        using var stale = await admin.PutAsJsonAsync($"{_path}/{id}", edited);
        var back = await admin.GetFromJsonAsync<JsonElement>($"{_path}/{id}");

        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
        Assert.Equal(version + 1, back.GetProperty("map").GetProperty("version").GetInt64());
        Assert.Equal(2, back.GetProperty("map").GetProperty("blocks").GetArrayLength());
        // A block's size and pin are kept (ADR 0080); one saved without them reads as the standard card.
        var firewall = back.GetProperty("map").GetProperty("blocks")[0];
        Assert.Equal((240.0, 120.0, true), (firewall.GetProperty("width").GetDouble(), firewall.GetProperty("height").GetDouble(), firewall.GetProperty("pinned").GetBoolean()));
        Assert.Equal(JsonValueKind.Null, back.GetProperty("map").GetProperty("blocks")[1].GetProperty("width").ValueKind);
        Assert.Equal(0, back.GetProperty("matches").GetArrayLength());
        var states = back.GetProperty("blocks").EnumerateArray().ToDictionary(one => one.GetProperty("id").GetString()!, one => one.GetProperty("state").GetString());
        Assert.Equal("drawn", states["fw"]);
        Assert.Equal("unseen", states["orders"]);
        Assert.False(back.GetProperty("lines")[0].GetProperty("seen").GetBoolean());
    }

    [Fact]
    public async Task Save_BrokenMap_Returns400WithWhatIsWrong()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var map = await (await admin.PostAsJsonAsync(_path, new { name = "Payments" })).Content.ReadFromJsonAsync<JsonElement>();
        var id = map.GetProperty("id").GetString()!;

        using var saved = await admin.PutAsJsonAsync(
            $"{_path}/{id}",
            new { id, name = "Payments", version = map.GetProperty("version").GetInt64(), zones = Array.Empty<object>(), blocks = Array.Empty<object>(), lines = new[] { new { id = "l1", from = "a", to = "b", kind = "calls" } } });

        Assert.Equal(HttpStatusCode.BadRequest, saved.StatusCode);
        Assert.Contains("two different blocks", await saved.Content.ReadAsStringAsync(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task Add_FromTheDependencyMap_AddsLinkedBlocksOnceAndWritesTheAuditTrail()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var map = await (await admin.PostAsJsonAsync(_path, new { name = "Shop" })).Content.ReadFromJsonAsync<JsonElement>();
        var id = map.GetProperty("id").GetString()!;
        var addition = new
        {
            version = map.GetProperty("version").GetInt64(),
            zone = (string?)null,
            blocks = new[]
            {
                new { link = "service:production:shop-web", name = "shop-web", x = 0.0, y = 0.0 },
                new { link = "service:production:orders-api", name = "orders-api", x = 200.0, y = 0.0 },
            },
            lines = new[] { new { from = "service:production:shop-web", to = "service:production:orders-api", kind = "calls" } },
        };

        using var added = await admin.PostAsJsonAsync($"{_path}/{id}/add", addition);
        var result = await added.Content.ReadFromJsonAsync<JsonElement>();
        using var again = await admin.PostAsJsonAsync($"{_path}/{id}/add", addition with { });

        Assert.Equal(HttpStatusCode.OK, added.StatusCode);
        Assert.Equal((2, 1, 0), (result.GetProperty("blocks").GetInt32(), result.GetProperty("lines").GetInt32(), result.GetProperty("already").GetInt32()));

        // From the old version again: refused, so nothing is added twice behind someone's back.
        Assert.Equal(HttpStatusCode.Conflict, again.StatusCode);

        var record = await WaitForAuditAsync(admin, "veyra.topology.map.saved");
        Assert.Contains("added 2 blocks and 1 lines", record.GetProperty("body").GetString(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task Changes_ViewerWithoutEdit_Returns403ButReads()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var user = await admin.PostAsJsonAsync(
            "/api/v1/users",
            new { email = "viewer@example.com", displayName = "Viewer", role = "Viewer", password = _password, teams = new[] { VeyraApiFactory.EveryoneTeam } });
        user.EnsureSuccessStatusCode();
        using var viewer = await factory.CreateSignedInClientAsync("viewer@example.com", _password);

        using var made = await viewer.PostAsJsonAsync(_path, new { name = "Mine" });
        using var list = await viewer.GetAsync(new Uri(_path, UriKind.Relative));

        Assert.Equal(HttpStatusCode.Forbidden, made.StatusCode);
        Assert.Equal(HttpStatusCode.OK, list.StatusCode);
    }

    [Fact]
    public async Task Read_ByATeamThatCannotSeeABlock_WithholdsItsNameLinkAndNotes()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var made = await (await admin.PostAsJsonAsync(_path, new { name = "Platform" })).Content.ReadFromJsonAsync<JsonElement>();
        var id = made.GetProperty("id").GetString()!;
        var both = new
        {
            id,
            name = "Platform",
            version = made.GetProperty("version").GetInt64(),
            zones = Array.Empty<object>(),
            blocks = new object[]
            {
                new { id = "orders", name = "orders-api", kind = "service", link = "service:production:orders-api", zone = (string?)null, x = 0.0, y = 0.0 },
                new { id = "payroll", name = "payroll", kind = "service", link = "service:staging:payroll", zone = (string?)null, x = 200.0, y = 0.0, note = "Pays people" },
            },
            lines = new[] { new { id = "l1", from = "orders", to = "payroll", kind = "calls", note = "Nightly export" } },
        };
        (await admin.PutAsJsonAsync($"{_path}/{id}", both)).EnsureSuccessStatusCode();
        using var petra = await ProductionViewerAsync(factory, admin);

        // Petra reads the map with the staging block withheld: its place, without its name, link, or notes.
        var read = await petra.GetFromJsonAsync<JsonElement>($"{_path}/{id}");
        var payroll = read.GetProperty("map").GetProperty("blocks").EnumerateArray().Single(one => one.GetProperty("id").GetString() == "payroll");
        Assert.Equal("A block you cannot see", payroll.GetProperty("name").GetString());
        Assert.Equal(JsonValueKind.Null, payroll.GetProperty("link").ValueKind);
        Assert.Equal(JsonValueKind.Null, read.GetProperty("map").GetProperty("lines")[0].GetProperty("note").ValueKind);
        Assert.DoesNotContain("Pays people", read.GetRawText(), StringComparison.Ordinal);
        Assert.DoesNotContain("service:staging:payroll", read.GetRawText(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task SaveAndCreate_NameInAnotherCase_IsTakenAndASaveSays400()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var first = await admin.PostAsJsonAsync(_path, new { name = "Prod" });
        using var second = await admin.PostAsJsonAsync(_path, new { name = "prod" });
        var other = await (await admin.PostAsJsonAsync(_path, new { name = "Staging" })).Content.ReadFromJsonAsync<JsonElement>();
        var id = other.GetProperty("id").GetString()!;

        using var renamed = await admin.PutAsJsonAsync(
            $"{_path}/{id}",
            new { id, name = "PROD", version = other.GetProperty("version").GetInt64(), zones = Array.Empty<object>(), blocks = Array.Empty<object>(), lines = Array.Empty<object>() });

        Assert.Equal(HttpStatusCode.Created, first.StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, second.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, renamed.StatusCode);
        Assert.Contains("already called", await renamed.Content.ReadAsStringAsync(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task Save_LongDismissedEntry_Returns400()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var map = await (await admin.PostAsJsonAsync(_path, new { name = "Big" })).Content.ReadFromJsonAsync<JsonElement>();
        var id = map.GetProperty("id").GetString()!;

        using var saved = await admin.PutAsJsonAsync(
            $"{_path}/{id}",
            new { id, name = "Big", version = map.GetProperty("version").GetInt64(), zones = Array.Empty<object>(), blocks = Array.Empty<object>(), lines = Array.Empty<object>(), dismissed = new[] { new string('x', 5_000) } });

        Assert.Equal(HttpStatusCode.BadRequest, saved.StatusCode);
    }

    [Fact]
    public async Task Changes_TeamWithEditOnTopologyMapsOnly_MakesAMapButCannotOpenTheDependencyMap()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var editor = await TeamMemberAsync(factory, admin, "maps@example.com", new Dictionary<string, string> { ["topology-maps"] = "edit" });

        using var made = await editor.PostAsJsonAsync(_path, new { name = "Ours" });
        using var dependencies = await editor.GetAsync(new Uri("/api/v1/topology", UriKind.Relative));

        // Topology maps are their own area: a team may edit its maps without opening the observed dependency map.
        Assert.Equal(HttpStatusCode.Created, made.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, dependencies.StatusCode);
    }

    [Fact]
    public async Task Read_TeamWithTheDependencyMapOnly_Returns403()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var viewer = await TeamMemberAsync(factory, admin, "deps@example.com", new Dictionary<string, string> { ["topology"] = "view" });

        using var list = await viewer.GetAsync(new Uri(_path, UriKind.Relative));

        Assert.Equal(HttpStatusCode.Forbidden, list.StatusCode);
    }

    // An Editor in a team of their own with the given areas.
    private static async Task<HttpClient> TeamMemberAsync(VeyraApiFactory factory, HttpClient admin, string email, Dictionary<string, string> areas)
    {
        using var team = await admin.PostAsJsonAsync(
            "/api/v1/teams",
            new
            {
                name = email,
                areas,
                simpleOnly = false,
                showSqlText = true,
                showLogBodies = true,
                showRequestDetails = true,
                environments = (string[]?)null,
                blocks = (string[]?)null,
            });
        team.EnsureSuccessStatusCode();
        var made = (await team.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString();
        using var user = await admin.PostAsJsonAsync(
            "/api/v1/users",
            new { email, displayName = email, role = "Editor", password = _password, teams = new[] { made } });
        user.EnsureSuccessStatusCode();

        return await factory.CreateSignedInClientAsync(email, _password);
    }

    // A team that sees production only and views topology maps, and an Editor in it.
    private static async Task<HttpClient> ProductionViewerAsync(VeyraApiFactory factory, HttpClient admin)
    {
        using var team = await admin.PostAsJsonAsync(
            "/api/v1/teams",
            new
            {
                name = "Production",
                areas = new Dictionary<string, string> { ["overview"] = "view", ["topology-maps"] = "view" },
                simpleOnly = false,
                showSqlText = true,
                showLogBodies = true,
                showRequestDetails = true,
                environments = new[] { "production" },
                blocks = (string[]?)null,
            });
        team.EnsureSuccessStatusCode();
        var made = (await team.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetString();
        using var user = await admin.PostAsJsonAsync(
            "/api/v1/users",
            new { email = "petra@example.com", displayName = "Petra", role = "Editor", password = _password, teams = new[] { made } });
        user.EnsureSuccessStatusCode();

        return await factory.CreateSignedInClientAsync("petra@example.com", _password);
    }

    private static object Map(string id, long version) => new
    {
        id,
        name = "Production platform",
        version,
        zones = new[] { new { id = "dmz", name = "DMZ", kind = "network", parent = (string?)null, x = 0.0, y = 0.0, width = 300.0, height = 200.0 } },
        blocks = new object[]
        {
            new { id = "fw", name = "Edge firewall", kind = "network", link = (string?)null, zone = "dmz", x = 20.0, y = 40.0, width = 240.0, height = 120.0, pinned = true },
            new { id = "orders", name = "orders-api", kind = "service", link = "service:production:orders-api", zone = (string?)null, x = 400.0, y = 40.0 },
        },
        lines = new[] { new { id = "l1", from = "fw", to = "orders", kind = "calls" } },
    };

    // The audit writer chains in the background: wait for the record.
    private static async Task<JsonElement> WaitForAuditAsync(HttpClient reader, string action)
    {
        var deadline = DateTime.UtcNow + TimeSpan.FromSeconds(10);

        while (true)
        {
            var from = Uri.EscapeDataString(DateTimeOffset.UtcNow.AddDays(-1).ToString("O"));
            var page = await reader.GetFromJsonAsync<JsonElement>($"/api/v1/audit?action={Uri.EscapeDataString(action)}&from={from}");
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
