using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Veyra.Testing;

namespace Veyra.Api.Tests.Query;

/// <summary>
/// The Data flow over the API: records sent over OTLP, then counted on their way in (VEY-125, ADR 0045).
/// </summary>
[Collection(PostgresGroup.Name)]
public class DataFlowEndpointTests(PostgresFixture postgres)
{
    [Fact]
    public async Task Get_AfterAnSdkSendsLogs_CountsTheSenderAndTheStoredRecords()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        using var created = await admin.PostAsJsonAsync("/api/v1/ingestion-keys", new { name = "flow sender" });
        created.EnsureSuccessStatusCode();
        var secret = (await created.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("secret").GetString();
        using var sender = factory.CreateHttpsClient();
        sender.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", secret);
        const string json = """
            {"resourceLogs":[{"resource":{"attributes":[
              {"key":"service.name","value":{"stringValue":"orders-api"}},
              {"key":"telemetry.sdk.name","value":{"stringValue":"opentelemetry"}}]},
             "scopeLogs":[{"logRecords":[{"severityNumber":9,"body":{"stringValue":"order placed"}},
                                         {"severityNumber":9,"body":{"stringValue":"order paid"}}]}]}]}
            """;

        using var sent = await sender.PostAsync(
            new Uri("/v1/logs", UriKind.Relative),
            new StringContent(json, Encoding.UTF8, "application/json"));
        Assert.Equal(HttpStatusCode.OK, sent.StatusCode);
        var flow = await WaitForStoredAsync(admin);

        var sdk = flow.GetProperty("senders").EnumerateArray().First();
        Assert.Equal(("sdk", 1), (sdk.GetProperty("kind").GetString(), sdk.GetProperty("count").GetInt32()));
        Assert.Equal("orders-api", sdk.GetProperty("names")[0].GetString());
        Assert.Equal(
            ["logs", "metrics", "traces"],
            flow.GetProperty("queues").EnumerateArray().Select(queue => queue.GetProperty("signal").GetString()));
        Assert.True(flow.GetProperty("figures").GetProperty("receivedPerSecond").GetDouble() > 0);
        Assert.Equal(3, flow.GetProperty("storage").GetProperty("stores").GetArrayLength());
        Assert.False(string.IsNullOrEmpty(flow.GetProperty("storage").GetProperty("database").GetString()));
    }

    [Fact]
    public async Task Get_WithoutSigningIn_Returns401()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var anonymous = factory.CreateHttpsClient();

        using var response = await anonymous.GetAsync(new Uri("/api/v1/data-flow", UriKind.Relative));

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    // The writer stores the records a moment after the receiver answers.
    private static async Task<JsonElement> WaitForStoredAsync(HttpClient admin)
    {
        for (var attempt = 0; attempt < 100; attempt++)
        {
            var flow = await admin.GetFromJsonAsync<JsonElement>("/api/v1/data-flow");

            if (flow.GetProperty("figures").GetProperty("storedPerSecond").GetDouble() > 0)
            {
                return flow;
            }

            await Task.Delay(100);
        }

        throw new TimeoutException("The logs were never stored.");
    }
}
