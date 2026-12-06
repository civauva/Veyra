using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Veyra.Testing;

namespace Veyra.Api.Tests.Query;

/// <summary>Explore's one query, parsed once for every signal (ADR 0058).</summary>
[Collection(PostgresGroup.Name)]
public class ExploreEndpointTests(PostgresFixture postgres)
{
    [Fact]
    public async Task GetParse_Anonymous_ReturnsUnauthorized()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var anonymous = factory.CreateHttpsClient();

        using var response = await anonymous.GetAsync(new Uri("/api/v1/explore/parse?q=a", UriKind.Relative));

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task GetParse_Query_AnswersTheTermsAndWhatEachSignalCannotUse()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var q = Uri.EscapeDataString("customer.id:88412 level>=warn");

        var parse = await admin.GetFromJsonAsync<JsonElement>($"/api/v1/explore/parse?q={q}");

        var terms = parse.GetProperty("terms").EnumerateArray().ToList();
        Assert.Equal(["attribute", "level"], terms.Select(term => term.GetProperty("field").GetString()));
        var signals = parse.GetProperty("signals");
        Assert.True(signals.GetProperty("logs").GetProperty("usable").GetBoolean());
        Assert.Empty(signals.GetProperty("logs").GetProperty("refusals").EnumerateArray());

        var traces = Assert.Single(signals.GetProperty("traces").GetProperty("refusals").EnumerateArray().ToList());
        Assert.False(signals.GetProperty("traces").GetProperty("usable").GetBoolean());
        Assert.Equal((18, 29), (traces.GetProperty("start").GetInt32(), traces.GetProperty("end").GetInt32()));
        Assert.StartsWith("Traces have no level", traces.GetProperty("reason").GetString(), StringComparison.Ordinal);

        var metrics = signals.GetProperty("metrics").GetProperty("refusals").EnumerateArray().ToList();
        Assert.Equal(2, metrics.Count);
        Assert.StartsWith(
            "customer.id is not a metric label",
            metrics[0].GetProperty("reason").GetString(),
            StringComparison.Ordinal);
    }

    [Fact]
    public async Task GetParse_BrokenQuery_IsAProblemWithItsPlace()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();

        using var response = await admin.GetAsync(new Uri("/api/v1/explore/parse?q=service%3A", UriKind.Relative));
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(8, problem.GetProperty("position").GetInt32());
        Assert.Equal("a value", problem.GetProperty("expected").GetString());
    }
}
