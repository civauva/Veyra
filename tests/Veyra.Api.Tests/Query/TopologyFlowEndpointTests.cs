using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Veyra.Core.Traces;
using Veyra.Testing;

namespace Veyra.Api.Tests.Query;

/// <summary>
/// A line of the map opened over the API: its figures, its steps, and its sample calls (VEY-214, ADR 0069).
/// </summary>
[Collection(PostgresGroup.Name)]
public class TopologyFlowEndpointTests(PostgresFixture postgres)
{
    private const string _edge = "service:production:orders-api->database:production:postgresql pg-01";

    private static readonly (string Key, string Value)[] _db =
        [("db.system.name", "postgresql"), ("server.address", "pg-01")];

    [Fact]
    public async Task Flow_AfterSpans_AnswersItsEndsFiguresStepsAndCalls()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow.AddMinutes(-2);
        await WriteAsync(factory, now);

        var flow = await admin.GetFromJsonAsync<JsonElement>(
            $"/api/v1/topology/flow?environment=production&edge={Uri.EscapeDataString(_edge)}");
        var simple = await admin.GetFromJsonAsync<JsonElement>(
            $"/api/v1/topology/flow?environment=production&view=simple&edge={Uri.EscapeDataString(_edge)}");

        Assert.Equal("orders-api", flow.GetProperty("from").GetProperty("name").GetString());
        Assert.Equal("database:production:postgresql pg-01", flow.GetProperty("to").GetProperty("id").GetString());
        Assert.Equal((2, 1), (flow.GetProperty("calls").GetInt64(), flow.GetProperty("errors").GetInt64()));
        Assert.Equal("failing", flow.GetProperty("health").GetString());
        Assert.Equal(2, flow.GetProperty("steps").EnumerateArray().Sum(step => step.GetProperty("calls").GetInt64()));
        var failed = Assert.Single(flow.GetProperty("failed").EnumerateArray());
        Assert.Equal("b3".PadLeft(16, '0'), failed.GetProperty("spanId").GetString());
        Assert.Equal("GET /orders", failed.GetProperty("route").GetString());
        Assert.Equal("deadlock victim", failed.GetProperty("message").GetString());
        Assert.Single(flow.GetProperty("slowest").EnumerateArray());
        Assert.Equal(JsonValueKind.Null, simple.GetProperty("slowest").ValueKind);
        Assert.Equal(0, flow.GetProperty("before").GetProperty("calls").GetInt64());
    }

    [Fact]
    public async Task Flow_UnknownOrMissingEdge_Returns404Or400()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        await WriteAsync(factory, DateTimeOffset.UtcNow.AddMinutes(-2));

        using var unknown = await admin.GetAsync(new Uri("/api/v1/topology/flow?edge=nope", UriKind.Relative));
        using var missing = await admin.GetAsync(new Uri("/api/v1/topology/flow", UriKind.Relative));

        Assert.Equal(HttpStatusCode.NotFound, unknown.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, missing.StatusCode);
    }

    private static Task WriteAsync(VeyraApiFactory factory, DateTimeOffset now) =>
        factory.Services.GetRequiredService<ISpanWriter>().WriteAsync(
        [
            Span("b1", null, "orders-api", SpanKind.Server, now, 30, SpanStatus.Unset, null) with
            {
                Name = "GET /orders",
            },
            Span("b2", "b1", "orders-api", SpanKind.Client, now, 4, SpanStatus.Unset, null, _db),
            Span(
                "b3",
                "b1",
                "orders-api",
                SpanKind.Client,
                now.AddMilliseconds(5),
                12,
                SpanStatus.Error,
                "deadlock victim",
                _db),
        ], CancellationToken.None);

    private static Span Span(
        string id,
        string? parent,
        string service,
        SpanKind kind,
        DateTimeOffset at,
        int milliseconds,
        SpanStatus status,
        string? message,
        params (string Key, string Value)[] attributes) => new(
        "0af7651916cd43dd8448eb211c80319d",
        id.PadLeft(16, '0'),
        parent?.PadLeft(16, '0'),
        "call",
        kind,
        at,
        TimeSpan.FromMilliseconds(milliseconds),
        status,
        message,
        service,
        "production",
        null,
        attributes.ToDictionary(pair => pair.Key, pair => pair.Value),
        new Dictionary<string, string> { ["service.name"] = service },
        [],
        [],
        SpanDropped.None);
}
