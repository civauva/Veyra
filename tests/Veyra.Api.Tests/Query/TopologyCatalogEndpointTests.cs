using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Veyra.Testing;

namespace Veyra.Api.Tests.Query;

/// <summary>
/// The topology catalog as Settings → Topology and the map's edit mode keep it (ADR 0046): one catalog with a version,
/// so neither overwrites the other; system IDs for life; every save in the audit trail; a search on the server.
/// </summary>
[Collection(PostgresGroup.Name)]
public class TopologyCatalogEndpointTests(PostgresFixture postgres)
{
    private const string _path = "/api/v1/topology/catalog";

    [Fact]
    public async Task GetCatalog_NothingSaved_IsVersionZero()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        var catalog = await admin.GetFromJsonAsync<JsonElement>(_path);

        Assert.Equal(0, catalog.GetProperty("version").GetInt64());
        Assert.Equal(JsonValueKind.Null, catalog.GetProperty("savedBy").ValueKind);
    }

    [Fact]
    public async Task SaveCatalog_FromTheVersionRead_SavesAndMovesTheVersionOn()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var saved = await admin.PutAsJsonAsync(_path, Catalog(0, ("sys-a", "Shop")));
        var back = await admin.GetFromJsonAsync<JsonElement>(_path);

        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        Assert.Equal(1, back.GetProperty("version").GetInt64());
        Assert.False(string.IsNullOrEmpty(back.GetProperty("savedBy").GetString()));
    }

    [Fact]
    public async Task SaveCatalog_FromAnOlderVersion_Returns409AndKeepsTheNewer()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var first = await admin.PutAsJsonAsync(_path, Catalog(0, ("sys-a", "Shop")));

        using var stale = await admin.PutAsJsonAsync(_path, Catalog(0, ("sys-b", "Billing")));
        var back = await admin.GetFromJsonAsync<JsonElement>(_path);

        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
        Assert.Contains("changed", await stale.Content.ReadAsStringAsync(), StringComparison.Ordinal);
        Assert.Equal("Shop", Assert.Single(back.GetProperty("systems").EnumerateArray()).GetProperty("name").GetString());
    }

    [Fact]
    public async Task SaveCatalog_RenamingASystem_KeepsItsId()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var first = await admin.PutAsJsonAsync(_path, Catalog(0, ("sys-a", "Shop")));

        using var renamed = await admin.PutAsJsonAsync(_path, Catalog(1, ("sys-a", "Webshop")));
        var back = await admin.GetFromJsonAsync<JsonElement>(_path);

        Assert.Equal(HttpStatusCode.OK, renamed.StatusCode);
        var system = Assert.Single(back.GetProperty("systems").EnumerateArray());
        Assert.Equal(("sys-a", "Webshop"), (system.GetProperty("id").GetString(), system.GetProperty("name").GetString()));
    }

    [Fact]
    public async Task SaveCatalog_ReusingTheIdOfARemovedSystem_Returns400()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var first = await admin.PutAsJsonAsync(_path, Catalog(0, ("sys-a", "Shop")));
        using var removed = await admin.PutAsJsonAsync(_path, Catalog(1));

        using var reused = await admin.PutAsJsonAsync(_path, Catalog(2, ("sys-a", "Billing")));

        Assert.Equal(HttpStatusCode.OK, removed.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, reused.StatusCode);
        Assert.Contains("sys-a", await reused.Content.ReadAsStringAsync(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task SaveCatalog_WritesWhatChangedToTheAuditTrail()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var first = await admin.PutAsJsonAsync(_path, Catalog(0, ("sys-a", "Shop")));

        var record = await WaitForAuditAsync(admin, "veyra.topology.catalog.saved");

        Assert.Equal("topology catalog", record.GetProperty("target").GetString());
        Assert.Contains("Shop", record.GetProperty("body").GetString(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task GetCatalog_Search_AnswersOnlyTheRowsThatMatch()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var first = await admin.PutAsJsonAsync(_path, Catalog(0, ("sys-a", "Shop"), ("sys-b", "Billing")));

        var found = await admin.GetFromJsonAsync<JsonElement>($"{_path}?search=bill");

        Assert.Equal(
            ["Billing"],
            found.GetProperty("systems").EnumerateArray().Select(system => system.GetProperty("name").GetString()));
        Assert.Equal(1, found.GetProperty("version").GetInt64());
    }

    private static object Catalog(long version, params (string Id, string Name)[] systems) => new
    {
        version,
        systems = systems.Select(system => new { id = system.Id, name = system.Name, criticality = (string?)null }),
        nodes = Array.Empty<object>(),
        edges = Array.Empty<object>(),
    };

    // The audit writer chains in the background: wait for the record.
    private static async Task<JsonElement> WaitForAuditAsync(HttpClient reader, string action)
    {
        var deadline = DateTime.UtcNow + TimeSpan.FromSeconds(10);

        while (true)
        {
            var from = Uri.EscapeDataString(DateTimeOffset.UtcNow.AddDays(-1).ToString("O"));
            var page = await reader.GetFromJsonAsync<JsonElement>(
                $"/api/v1/audit?action={Uri.EscapeDataString(action)}&from={from}");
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
