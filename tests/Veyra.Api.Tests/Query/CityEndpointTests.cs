using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Veyra.Core.Traces;
using Veyra.Testing;

namespace Veyra.Api.Tests.Query;

/// <summary>
/// The city over the API: the topology's one model laid out in districts and lots that stay (ADR 0052).
/// </summary>
[Collection(PostgresGroup.Name)]
public class CityEndpointTests(PostgresFixture postgres)
{
    [Fact]
    public async Task Get_AfterSpans_AnswersTheModelAndTheCity_AndKeepsEachLot()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var spans = factory.Services.GetRequiredService<ISpanWriter>();
        var now = DateTimeOffset.UtcNow.AddMinutes(-2);
        await spans.WriteAsync(
        [
            Span("a1", null, "shop-web", SpanKind.Server, now),
            Span("a2", "a1", "shop-web", SpanKind.Client, now, ("server.address", "orders-api")),
            Span("b1", "a2", "orders-api", SpanKind.Server, now),
            Span("b2", "b1", "orders-api", SpanKind.Client, now, ("server.address", "api.stripe.com")),
        ], CancellationToken.None);

        var first = await admin.GetFromJsonAsync<JsonElement>("/api/v1/city?environment=production");

        // A new service that sorts first arrives; every block already standing keeps its lot.
        await spans.WriteAsync([Span("c1", null, "audit-api", SpanKind.Server, now)], CancellationToken.None);
        var second = await admin.GetFromJsonAsync<JsonElement>("/api/v1/city?environment=production");

        Assert.Equal("system", first.GetProperty("group").GetString());
        Assert.Equal(
            ["none", "outside"],
            first.GetProperty("districts").EnumerateArray().Select(district => district.GetProperty("id").GetString()));
        Assert.Equal(
            first.GetProperty("model").GetProperty("nodes").GetArrayLength(),
            first.GetProperty("buildings").GetArrayLength());
        var stripe = Lots(first).Single(lot => lot.Id == "external::api.stripe.com");
        Assert.Equal("outside", stripe.District);
        Assert.Contains(
            first.GetProperty("streets").EnumerateArray(),
            street => street.GetProperty("kind").GetString() == "street"
                && street.GetProperty("to").GetString() == "outside");
        var before = Lots(first).ToDictionary(lot => lot.Id);
        Assert.All(
            Lots(second).Where(lot => before.ContainsKey(lot.Id)),
            lot => Assert.Equal(before[lot.Id], lot));
        Assert.Equal(2, Lots(second).Single(lot => lot.Id == "service:production:audit-api").Lot);
    }

    [Fact]
    public async Task Get_BlockPinnedInTheCatalog_StandsPinnedOnItsLot()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow.AddMinutes(-2);
        await factory.Services.GetRequiredService<ISpanWriter>().WriteAsync(
            [Span("a1", null, "shop-web", SpanKind.Server, now)],
            CancellationToken.None);
        var catalog = new
        {
            version = 0L,
            systems = Array.Empty<object>(),
            nodes = new[]
            {
                new
                {
                    id = "service:production:shop-web",
                    system = (string?)null,
                    criticality = (string?)null,
                    pinned = (object?)null,
                    hidden = false,
                    cityPinned = true,
                },
            },
            edges = Array.Empty<object>(),
        };

        using var saved = await admin.PutAsJsonAsync("/api/v1/topology/catalog", catalog);
        var back = await admin.GetFromJsonAsync<JsonElement>("/api/v1/topology/catalog");
        var city = await admin.GetFromJsonAsync<JsonElement>("/api/v1/city?environment=production");

        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        Assert.True(back.GetProperty("nodes")[0].GetProperty("cityPinned").GetBoolean());
        var shop = city.GetProperty("buildings")
            .EnumerateArray()
            .Single(building => building.GetProperty("nodeId").GetString() == "service:production:shop-web");
        Assert.True(shop.GetProperty("pinned").GetBoolean());
    }

    [Fact]
    public async Task Get_UnknownGrouping_Returns400()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var response = await admin.GetAsync(new Uri("/api/v1/city?group=street", UriKind.Relative));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Get_ByHostAndAPath_AnswersHostDistrictsAndTheWayOfTheAlert()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow.AddMinutes(-2);
        await factory.Services.GetRequiredService<ISpanWriter>().WriteAsync(
        [
            Span("a1", null, "shop-web", SpanKind.Server, now),
            Span("a2", "a1", "shop-web", SpanKind.Client, now, ("server.address", "orders-api")),
            Span("b1", "a2", "orders-api", SpanKind.Server, now),
        ], CancellationToken.None);

        var city = await admin.GetFromJsonAsync<JsonElement>(
            "/api/v1/city?environment=production&group=host&path="
                + Uri.EscapeDataString("service:production:orders-api"));

        Assert.Equal("host", city.GetProperty("group").GetString());
        Assert.Equal(
            ["service:production:shop-web", "service:production:orders-api"],
            city.GetProperty("model").GetProperty("path").EnumerateArray().Select(id => id.GetString()));
        Assert.True(city.GetProperty("pathRoute").GetArrayLength() >= 2);
    }

    [Fact]
    public async Task Get_SimpleView_TrimsTheModelOnTheServer()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        var map = await admin.GetFromJsonAsync<JsonElement>("/api/v1/topology?view=simple");
        var city = await admin.GetFromJsonAsync<JsonElement>("/api/v1/city?view=simple");

        Assert.False(map.GetProperty("mayEdit").GetBoolean());
        Assert.False(city.GetProperty("model").GetProperty("mayEdit").GetBoolean());
        Assert.Equal(0, city.GetProperty("model").GetProperty("hidden").GetArrayLength());
    }

    private static List<(string Id, string District, int Lot)> Lots(JsonElement city) =>
    [
        .. city.GetProperty("buildings").EnumerateArray().Select(building => (
            building.GetProperty("nodeId").GetString()!,
            building.GetProperty("district").GetString()!,
            building.GetProperty("lot").GetInt32())),
    ];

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
