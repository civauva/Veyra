using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Veyra.Alerting.NPlusOne;
using Veyra.Core.Traces;
using Veyra.Testing;

namespace Veyra.Api.Tests.Alerting;

/// <summary>A service's stored N+1 findings over the API (VEY-99, ADR 0039).</summary>
[Collection(PostgresGroup.Name)]
public class NPlusOneFindingsEndpointTests(PostgresFixture postgres)
{
    [Fact]
    public async Task List_ServiceWithAFinding_ReturnsItWithItsFigures()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow;
        await factory.Services.GetRequiredService<NPlusOneFindingStore>().RecordAsync(
            "production",
            "shop-api",
            [Call("/orders", "SELECT customers", 24)],
            now.AddMinutes(-10),
            CancellationToken.None);

        var answer = await admin.GetFromJsonAsync<JsonElement>(
            "/api/v1/findings/n-plus-one?service=shop-api&environment=production");

        Assert.True(answer.GetProperty("kept").GetBoolean());
        var finding = Assert.Single(answer.GetProperty("findings").EnumerateArray().ToList());
        Assert.Equal(
            ("production", "GET", "/orders", "SELECT customers"),
            (finding.GetProperty("environment").GetString(),
                finding.GetProperty("method").GetString(),
                finding.GetProperty("route").GetString(),
                finding.GetProperty("statement").GetString()));
        Assert.Equal(
            (24, 24, 1),
            (finding.GetProperty("mostCalls").GetInt32(),
                finding.GetProperty("latestCalls").GetInt32(),
                finding.GetProperty("reads").GetInt32()));
        Assert.Equal(JsonValueKind.Null, finding.GetProperty("goneAt").ValueKind);
    }

    [Theory]
    [InlineData("/api/v1/findings/n-plus-one")]
    [InlineData("/api/v1/findings/n-plus-one?service=shop-api&limit=0")]
    [InlineData("/api/v1/findings/n-plus-one?service=shop-api&from=2026-11-30T12:00:00Z&to=2026-11-30T11:00:00Z")]
    [InlineData("/api/v1/findings/n-plus-one?service=shop-api&from=2026-01-01T00:00:00Z&to=2026-11-30T00:00:00Z")]
    public async Task List_InvalidParameters_Returns400(string url)
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var response = await admin.GetAsync(new Uri(url, UriKind.Relative));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task List_SignedOut_Returns401()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var client = factory.CreateHttpsClient();

        using var response = await client.GetAsync(
            new Uri("/api/v1/findings/n-plus-one?service=shop-api", UriKind.Relative));

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    private static RouteCall Call(string route, string target, int most) => new(
        route,
        "GET",
        RouteCallKind.Database,
        target,
        RouteRequests: 40,
        Requests: 12,
        Calls: most * 12,
        MostPerRequest: most,
        Total: TimeSpan.FromSeconds(3),
        P95: TimeSpan.FromMilliseconds(4));
}
