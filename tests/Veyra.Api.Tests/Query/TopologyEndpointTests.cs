using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Veyra.Core.Traces;
using Veyra.Testing;

namespace Veyra.Api.Tests.Query;

/// <summary>The topology over the API: spans stored, then the map of who calls whom (VEY-125, ADR 0043).</summary>
[Collection(PostgresGroup.Name)]
public class TopologyEndpointTests(PostgresFixture postgres)
{
    [Fact]
    public async Task Get_AfterSpans_AnswersTheMapAndAFocus()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow.AddMinutes(-2);
        await factory.Services.GetRequiredService<ISpanWriter>().WriteAsync(
        [
            Span("a1", null, "shop-web", SpanKind.Server, now),
            Span("a2", "a1", "shop-web", SpanKind.Client, now, ("server.address", "orders-api")),
            Span("b1", "a2", "orders-api", SpanKind.Server, now),
            Span(
                "b2",
                "b1",
                "orders-api",
                SpanKind.Client,
                now,
                ("db.system.name", "postgresql"),
                ("server.address", "pg-01")),
        ], CancellationToken.None);

        var map = await admin.GetFromJsonAsync<JsonElement>("/api/v1/topology?environment=production");
        var focus = await admin.GetFromJsonAsync<JsonElement>(
            $"/api/v1/topology?environment=production&focus={Uri.EscapeDataString("service:production:orders-api")}");

        var nodes = map.GetProperty("nodes").EnumerateArray()
            .Select(node => node.GetProperty("id").GetString())
            .ToList();
        Assert.Contains("service:production:shop-web", nodes);
        Assert.Contains("service:production:orders-api", nodes);
        Assert.Contains("database:production:postgresql pg-01", nodes);
        Assert.Equal(2, map.GetProperty("edges").GetArrayLength());
        Assert.Equal(
            ["service:production:shop-web"],
            focus.GetProperty("focus").GetProperty("blastRadius").EnumerateArray().Select(id => id.GetString()));
        Assert.Equal(
            ["database:production:postgresql pg-01"],
            focus.GetProperty("focus").GetProperty("suspects").EnumerateArray().Select(id => id.GetString()));
        Assert.Equal(
            ["service:production:orders-api"],
            focus.GetProperty("focus").GetProperty("members").EnumerateArray().Select(id => id.GetString()));
    }

    [Fact]
    public async Task Get_BlockSeenBefore_IsAnsweredQuiet_InALaterWindowWithoutIt()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var spans = DateTimeOffset.UtcNow.AddMinutes(-2);
        await factory.Services.GetRequiredService<ISpanWriter>().WriteAsync(
        [
            Span("a1", null, "shop-web", SpanKind.Server, spans),
            Span("a2", "a1", "shop-web", SpanKind.Client, spans, ("server.address", "orders-api")),
        ], CancellationToken.None);

        var first = await admin.GetFromJsonAsync<JsonElement>("/api/v1/topology");
        await Task.Delay(TimeSpan.FromMilliseconds(1100));
        var from = Uri.EscapeDataString(DateTimeOffset.UtcNow.AddMilliseconds(-500).ToString("O"));
        var later = await admin.GetFromJsonAsync<JsonElement>($"/api/v1/topology?from={from}");
        var simple = await admin.GetFromJsonAsync<JsonElement>($"/api/v1/topology?from={from}&view=simple");

        var seen = first.GetProperty("nodes").EnumerateArray()
            .Single(node => node.GetProperty("id").GetString() == "service:production:shop-web");
        Assert.False(seen.GetProperty("quiet").GetBoolean());
        Assert.Equal(JsonValueKind.String, seen.GetProperty("firstSeen").ValueKind);
        var quiet = later.GetProperty("nodes").EnumerateArray()
            .Single(node => node.GetProperty("id").GetString() == "service:production:shop-web");
        Assert.True(quiet.GetProperty("quiet").GetBoolean());
        Assert.Equal("quiet", quiet.GetProperty("state").GetString());
        Assert.Empty(later.GetProperty("edges").EnumerateArray());
        Assert.Empty(simple.GetProperty("nodes").EnumerateArray());
    }

    [Fact]
    public async Task Get_PathRead_KeepsQuietBlocks_AndSaysSinceWhenBlocksAreRemembered()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var spans = DateTimeOffset.UtcNow.AddMinutes(-2);
        await factory.Services.GetRequiredService<ISpanWriter>().WriteAsync(
        [
            Span("a1", null, "shop-web", SpanKind.Server, spans),
        ], CancellationToken.None);

        var first = await admin.GetFromJsonAsync<JsonElement>("/api/v1/topology");
        await Task.Delay(TimeSpan.FromMilliseconds(1100));
        var from = Uri.EscapeDataString(DateTimeOffset.UtcNow.AddMilliseconds(-500).ToString("O"));
        var path = Uri.EscapeDataString("service:production:orders-api");
        var later = await admin.GetFromJsonAsync<JsonElement>($"/api/v1/topology?from={from}&path={path}");

        // The map always reads with the way of its first alert, so a path read is the whole map (ADR 0074).
        Assert.Contains(
            later.GetProperty("nodes").EnumerateArray(),
            node => node.GetProperty("id").GetString() == "service:production:shop-web"
                && node.GetProperty("quiet").GetBoolean());
        Assert.Equal(JsonValueKind.String, first.GetProperty("seenSince").ValueKind);
    }

    [Fact]
    public async Task Get_PastWindow_RecordsTheSightingAtItsEnd_NotNow()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow;
        await factory.Services.GetRequiredService<ISpanWriter>().WriteAsync(
        [
            Span("a1", null, "shop-web", SpanKind.Server, now.AddMinutes(-20)),
        ], CancellationToken.None);
        var end = now.AddMinutes(-15);

        await admin.GetFromJsonAsync<JsonElement>(
            $"/api/v1/topology?from={Uri.EscapeDataString(now.AddMinutes(-30).ToString("O"))}"
            + $"&to={Uri.EscapeDataString(end.ToString("O"))}");
        var live = await admin.GetFromJsonAsync<JsonElement>(
            $"/api/v1/topology?from={Uri.EscapeDataString(now.AddMinutes(-10).ToString("O"))}");

        // Seen last week is not seen now: in a later window without it, the block is quiet, not gone.
        var quiet = live.GetProperty("nodes").EnumerateArray()
            .Single(node => node.GetProperty("id").GetString() == "service:production:shop-web");
        Assert.True(quiet.GetProperty("quiet").GetBoolean());
        Assert.True(quiet.GetProperty("lastSeen").GetDateTimeOffset() <= end);
    }

    [Fact]
    public async Task SaveCatalog_Layout_IsKept_ButTheMapIsLaidOutFromTelemetry()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var before = await admin.GetFromJsonAsync<JsonElement>("/api/v1/topology");

        using var saved = await admin.PutAsJsonAsync(
            "/api/v1/topology/catalog",
            Catalog(0L, "fixed-new"));
        using var bad = await admin.PutAsJsonAsync(
            "/api/v1/topology/catalog",
            Catalog(1L, "frozen"));
        var after = await admin.GetFromJsonAsync<JsonElement>("/api/v1/topology");
        var catalog = await admin.GetFromJsonAsync<JsonElement>("/api/v1/topology/catalog");

        Assert.Equal("open", before.GetProperty("layout").GetString());
        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
        // The dependency map is observed only (ADR 0078): it is always laid out from what telemetry shows.
        Assert.Equal("open", after.GetProperty("layout").GetString());
        Assert.Equal("fixed-new", catalog.GetProperty("layout").GetString());
    }

    private static object Catalog(long version, string layout) => new
    {
        version,
        systems = Array.Empty<object>(),
        nodes = Array.Empty<object>(),
        edges = Array.Empty<object>(),
        layout,
    };

    [Fact]
    public async Task Get_WindowTooLong_Returns400()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var response = await admin.GetAsync(new Uri(
            "/api/v1/topology?from=2026-01-01T00:00:00Z&to=2026-03-01T00:00:00Z",
            UriKind.Relative));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task SaveCatalog_Admin_SavesIt_AndTheMapShowsItsSystemsButNothingDrawnByHand()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var catalog = new
        {
            version = 0L,
            systems = new[] { new { id = "sys-1", name = "Shop", criticality = "critical" } },
            nodes = new[]
            {
                new
                {
                    id = "external::adyen.com",
                    system = "sys-1",
                    criticality = (string?)null,
                    pinned = new { x = 400, y = 120 },
                    hidden = false,
                },
            },
            edges = new[]
            {
                new
                {
                    from = "service:production:payments-api",
                    to = "external::adyen.com",
                    kind = "calls",
                    criticality = "critical",
                    note = "Fallback",
                },
            },
        };

        using var saved = await admin.PutAsJsonAsync("/api/v1/topology/catalog", catalog);
        var back = await admin.GetFromJsonAsync<JsonElement>("/api/v1/topology/catalog");
        var map = await admin.GetFromJsonAsync<JsonElement>("/api/v1/topology");

        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        Assert.Equal("Shop", back.GetProperty("systems")[0].GetProperty("name").GetString());
        Assert.Equal("critical", back.GetProperty("edges")[0].GetProperty("criticality").GetString());

        // Observed only (ADR 0078): the declared dependency and the block only it names are on the topology maps, not
        // here; the system stays, for grouping by system, without its criticality.
        Assert.Empty(map.GetProperty("edges").EnumerateArray());
        Assert.DoesNotContain(
            map.GetProperty("nodes").EnumerateArray(),
            node => node.GetProperty("id").GetString() == "external::adyen.com");
        var shop = Assert.Single(
            map.GetProperty("groups").EnumerateArray().ToList(),
            group => group.GetProperty("kind").GetString() == "system");
        Assert.Equal(JsonValueKind.Null, shop.GetProperty("criticality").ValueKind);
    }

    [Fact]
    public async Task SaveCatalog_BlockSameAsAnother_IsKept_AndTheMapDrawsOneBlockWithBothNames()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow.AddMinutes(-2);
        await factory.Services.GetRequiredService<ISpanWriter>().WriteAsync(
        [
            Span("a1", null, "orders-api", SpanKind.Server, now),
            Span(
                "a2",
                "a1",
                "orders-api",
                SpanKind.Client,
                now,
                ("db.system.name", "postgresql"),
                ("server.address", "127.0.0.1")),
        ], CancellationToken.None);
        var catalog = new
        {
            version = 0L,
            systems = Array.Empty<object>(),
            nodes = new[]
            {
                new
                {
                    id = "database:production:postgresql 127.0.0.1",
                    system = (string?)null,
                    criticality = (string?)null,
                    pinned = (object?)null,
                    hidden = false,
                    sameAs = "database:production:postgresql pg-01",
                },
            },
            edges = Array.Empty<object>(),
        };

        using var saved = await admin.PutAsJsonAsync("/api/v1/topology/catalog", catalog);
        var back = await admin.GetFromJsonAsync<JsonElement>("/api/v1/topology/catalog");
        var map = await admin.GetFromJsonAsync<JsonElement>("/api/v1/topology?environment=production");

        // The application reaches the server as 127.0.0.1; the map draws it once, as pg-01 (ADR 0055).
        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        Assert.Equal(
            "database:production:postgresql pg-01",
            back.GetProperty("nodes")[0].GetProperty("sameAs").GetString());
        var database = map.GetProperty("nodes")
            .EnumerateArray()
            .Single(node => node.GetProperty("kind").GetString() == "database");
        Assert.Equal("database:production:postgresql pg-01", database.GetProperty("id").GetString());
        Assert.Equal("127.0.0.1", database.GetProperty("standsFor")[0].GetString());
        Assert.Equal(
            "database:production:postgresql pg-01",
            Assert.Single(map.GetProperty("edges").EnumerateArray().ToList()).GetProperty("to").GetString());
    }

    [Fact]
    public async Task SaveCatalog_BlockWithASize_IsKept_ButTheMapDrawsItAtItsOwnSize()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await factory.Services.GetRequiredService<ISpanWriter>().WriteAsync(
            [Span("a1", null, "orders-api", SpanKind.Server, DateTimeOffset.UtcNow.AddMinutes(-2))],
            CancellationToken.None);
        var catalog = new
        {
            version = 0L,
            systems = Array.Empty<object>(),
            nodes = new[]
            {
                new
                {
                    id = "service:production:orders-api",
                    system = (string?)null,
                    criticality = (string?)null,
                    pinned = (object?)null,
                    hidden = false,
                    size = new { width = 220d, height = 80d },
                },
            },
            edges = Array.Empty<object>(),
        };

        using var saved = await admin.PutAsJsonAsync("/api/v1/topology/catalog", catalog);
        var back = await admin.GetFromJsonAsync<JsonElement>("/api/v1/topology/catalog");
        var map = await admin.GetFromJsonAsync<JsonElement>("/api/v1/topology?environment=production");

        // The size stays in the catalog, but the observed map draws every block at its own size (ADR 0078).
        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        var size = back.GetProperty("nodes")[0].GetProperty("size");
        Assert.Equal((220d, 80d), (size.GetProperty("width").GetDouble(), size.GetProperty("height").GetDouble()));
        var orders = map.GetProperty("nodes")
            .EnumerateArray()
            .Single(node => node.GetProperty("id").GetString() == "service:production:orders-api");
        Assert.True(orders.TryGetProperty("size", out var drawn) is false || drawn.ValueKind == JsonValueKind.Null);
    }

    [Fact]
    public async Task SaveCatalog_BadCatalog_Returns400WithWhy_AndAnEditorIsForbidden()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var user = await admin.PostAsJsonAsync(
            "/api/v1/users",
            new
            {
                email = "editor@example.com",
                displayName = "Editor",
                role = "Editor",
                teams = new[] { VeyraApiFactory.EveryoneTeam },
                password = "another long secret",
            });
        user.EnsureSuccessStatusCode();
        using var editor = await factory.CreateSignedInClientAsync("editor@example.com", "another long secret");
        var looping = new
        {
            systems = Array.Empty<object>(),
            nodes = Array.Empty<object>(),
            edges = new[]
            {
                new
                {
                    from = "service::a",
                    to = "service::a",
                    kind = "calls",
                    criticality = (string?)null,
                    note = (string?)null,
                },
            },
        };

        using var bad = await admin.PutAsJsonAsync("/api/v1/topology/catalog", looping);
        using var forbidden = await editor.PutAsJsonAsync("/api/v1/topology/catalog", looping);
        var map = await editor.GetFromJsonAsync<JsonElement>("/api/v1/topology");

        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
        Assert.Contains("itself", await bad.Content.ReadAsStringAsync(), StringComparison.Ordinal);
        Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode);
        Assert.False(map.GetProperty("mayEdit").GetBoolean());
    }

    private static Span Span(
        string id,
        string? parent,
        string service,
        SpanKind kind,
        DateTimeOffset at,
        params (string Key, string Value)[] attributes) => new(
        "0af7651916cd43dd8448eb211c80319c",
        id.PadLeft(16, '0'),
        parent?.PadLeft(16, '0'),
        "call",
        kind,
        at,
        TimeSpan.FromMilliseconds(20),
        SpanStatus.Unset,
        null,
        service,
        "production",
        null,
        attributes.ToDictionary(pair => pair.Key, pair => pair.Value),
        new Dictionary<string, string> { ["service.name"] = service },
        [],
        [],
        SpanDropped.None);
}
