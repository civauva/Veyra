using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Veyra.Core.Telemetry;
using Veyra.Testing;

namespace Veyra.Api.Tests.Query;

/// <summary>
/// Event types over the API (ADR 0060, section 6): a line carries its template, and the list counts them.
/// </summary>
[Collection(PostgresGroup.Name)]
public class LogEventTypesEndpointTests(PostgresFixture postgres)
{
    private static readonly LogTemplate _paid = LogTemplate.Of("Order {OrderId} paid in {Elapsed} ms");

    [Fact]
    public async Task EventTypes_LinesWithATemplate_AreListedAndFoundByTheirType()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow;
        await factory.Services.GetRequiredService<ILogWriter>().WriteAsync(
            [Line(now.AddMinutes(-3), "Order 7 paid in 80 ms", _paid), Line(now.AddMinutes(-2), "Started", null)],
            CancellationToken.None);
        var range = $"from={Uri.EscapeDataString(now.AddHours(-1).ToString("O"))}"
            + $"&to={Uri.EscapeDataString(now.AddHours(1).ToString("O"))}";
        var hex = LogTemplate.Hex(_paid.Type);

        var types = await admin.GetFromJsonAsync<JsonElement>($"/api/v1/logs/event-types?{range}");
        var lines = await admin.GetFromJsonAsync<JsonElement>($"/api/v1/logs?{range}&q=type:{hex}");
        using var words = await admin.GetAsync(new Uri($"/api/v1/logs/event-types?{range}&q=paid", UriKind.Relative));

        var type = Assert.Single(types.GetProperty("items").EnumerateArray());
        Assert.Equal(
            (hex, _paid.Text, true, 1L),
            (type.GetProperty("type").GetString(), type.GetProperty("template").GetString(),
                type.GetProperty("new").GetBoolean(), type.GetProperty("records").GetInt64()));
        var line = Assert.Single(lines.GetProperty("items").EnumerateArray());
        Assert.Equal(
            (hex, _paid.Text),
            (line.GetProperty("eventType").GetString(), line.GetProperty("template").GetString()));
        Assert.Equal(HttpStatusCode.BadRequest, words.StatusCode);
    }

    private static LogRecord Line(DateTimeOffset at, string body, LogTemplate? template) => new(
        at,
        at,
        LogSeverity.Information,
        "Information",
        body,
        "orders",
        "production",
        null,
        null,
        new Dictionary<string, string>(),
        new Dictionary<string, string> { ["service.name"] = "orders" },
        Template: template);
}
