using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Veyra.Testing;

namespace Veyra.Api.Tests.Query;

/// <summary>
/// The reads of ADR 0058's Advanced instruments: a service's latency map, routes, and route; a route's requests,
/// points, and where their time goes; a SQL Server's waits by hour and the statements that waited. Each needs a
/// sign-in, refuses what it cannot read, and answers nothing found when there is nothing.
/// </summary>
[Collection(PostgresGroup.Name)]
public class AdvancedInstrumentsEndpointTests(PostgresFixture postgres)
{
    private const string _service = "/api/v1/metrics/services/checkout";

    private const string _server = "/api/v1/metrics/databases/microsoft.sql_server/SQL-01";

    private static readonly string[] _urls =
    [
        $"{_service}/latency-map",
        $"{_service}/routes",
        $"{_service}/route?route=/orders",
        "/api/v1/traces/requests?service=checkout",
        "/api/v1/traces/requests/points?service=checkout",
        "/api/v1/traces/requests/time?service=checkout",
        $"{_server}/waits",
        $"{_server}/waits/statements",
    ];

    [Fact]
    public async Task Get_Anonymous_ReturnsUnauthorized()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var anonymous = factory.CreateHttpsClient();

        foreach (var url in _urls)
        {
            using var response = await anonymous.GetAsync(new Uri(url, UriKind.Relative));

            Assert.True(response.StatusCode == HttpStatusCode.Unauthorized, $"{url} answered {response.StatusCode}.");
        }
    }

    [Fact]
    public async Task Get_NothingStored_AnswersEmptyOrNotFound_AndRefusesWhatItCannotRead()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        // Metrics a service never sent, and waits a server never reported, are not found.
        await AssertStatusAsync(admin, HttpStatusCode.NotFound, $"{_service}/latency-map", $"{_service}/routes", $"{_server}/waits");

        // A route's requests come from its spans: none stored is an empty answer, not a missing one.
        var requests = await admin.GetFromJsonAsync<JsonElement>("/api/v1/traces/requests?service=checkout");
        var points = await admin.GetFromJsonAsync<JsonElement>("/api/v1/traces/requests/points?service=checkout");
        var statements = await admin.GetFromJsonAsync<JsonElement>($"{_server}/waits/statements?range=1h");

        Assert.Empty(requests.GetProperty("requests").EnumerateArray());
        Assert.Empty(points.GetProperty("points").EnumerateArray());
        Assert.Empty(statements.GetProperty("statements").EnumerateArray());
        Assert.Equal("-waited", statements.GetProperty("sort").GetString());

        await AssertStatusAsync(
            admin,
            HttpStatusCode.BadRequest,
            $"{_service}/routes?sort=colour",
            $"{_service}/routes?steps=60&range=6h&pickFrom=2026-11-10T12:00:00Z&pickTo=2026-11-10T11:00:00Z",
            $"{_service}/routes?pickLowMs=1000&pickHighMs=100",
            $"{_service}/routes?pickLowMs=-1",
            $"{_service}/route",
            $"{_service}/latency-map?from=2026-11-10T12:00:00Z&to=2026-11-10T11:00:00Z",
            "/api/v1/traces/requests",
            "/api/v1/traces/requests?service=checkout&limit=0",
            "/api/v1/traces/requests?service=checkout&order=colour",
            "/api/v1/traces/requests/time",
            "/api/v1/traces/requests/time?service=checkout&parts=some",

            // A duration that is not a number, or longer than a day, is refused rather than failing the read.
            $"{_service}/routes?pickLowMs=Infinity",
            $"{_service}/routes?pickLowMs=NaN&pickHighMs=100",
            $"{_service}/routes?pickHighMs=1e300",
            $"{_service}/routes?pickLowMs=86400001",
            "/api/v1/traces/requests?service=checkout&minDurationMs=1e300",
            "/api/v1/traces/requests?service=checkout&maxDurationMs=Infinity",
            "/api/v1/traces/requests?service=checkout&minDurationMs=NaN",
            "/api/v1/traces/requests/points?service=checkout&maxDurationMs=86400001",
            "/api/v1/traces/requests?service=checkout&minDurationMs=-Infinity",
            $"{_server}/waits?group=colour",
            $"{_server}/waits?limit=101",
            $"{_server}/waits/statements?sort=colour",
            $"{_server}/waits/statements?limit=0");
    }

    private static async Task AssertStatusAsync(HttpClient client, HttpStatusCode expected, params string[] urls)
    {
        foreach (var url in urls)
        {
            using var response = await client.GetAsync(new Uri(url, UriKind.Relative));

            Assert.True(response.StatusCode == expected, $"{url} answered {response.StatusCode}, not {expected}.");
        }
    }
}
