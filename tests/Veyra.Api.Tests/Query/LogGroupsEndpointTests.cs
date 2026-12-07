using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Veyra.Core.LogQueries;
using Veyra.Core.Telemetry;
using Veyra.Testing;

namespace Veyra.Api.Tests.Query;

/// <summary>
/// <c>GET /api/v1/logs/groups</c> (ADR 0060, section 8): what the counts keep is counted over any range; any other
/// property is read from the lines over a day at most and within the budget, or refused with hints.
/// </summary>
[Collection(PostgresGroup.Name)]
public class LogGroupsEndpointTests(PostgresFixture postgres)
{
    [Fact]
    public async Task GetGroups_ByServiceOverAWeek_ReadsTheCounts()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow;
        await WriteAsync(
            factory,
            Record(now.AddMinutes(-3)),
            Record(now.AddMinutes(-2)),
            Record(now.AddMinutes(-1)) with { ServiceName = "billing" });

        var groups = await GetAsync(admin, "| count by service", now.AddDays(-7), now);

        Assert.Equal("counts", groups.GetProperty("source").GetString());
        Assert.Equal(
            [("payments", 2L), ("billing", 1L)],
            groups.GetProperty("groups").EnumerateArray().Select(group => (
                group.GetProperty("values")[0].GetString(),
                group.GetProperty("records").GetInt64())));
        Assert.Equal(3, groups.GetProperty("total").GetInt64());
        Assert.Equal("service", groups.GetProperty("stage").GetProperty("groupBy")[0].GetProperty("name").GetString());
        Assert.Equal(JsonValueKind.Null, groups.GetProperty("rest").ValueKind);
    }

    [Fact]
    public async Task GetGroups_ByAPropertyWithAMeasureOverAnHour_ReadsTheLines()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow;
        await WriteAsync(
            factory,
            Record(now.AddMinutes(-3), ("Tenant", "acme"), ("Elapsed", "10")),
            Record(now.AddMinutes(-2), ("Tenant", "acme"), ("Elapsed", "30")),
            Record(now.AddMinutes(-1), ("Tenant", "globex"), ("Elapsed", "7")));

        var groups = await GetAsync(admin, "| count by Tenant, max of Elapsed", now.AddHours(-1), now);

        Assert.Equal("records", groups.GetProperty("source").GetString());
        var acme = groups.GetProperty("groups")[0];
        Assert.Equal("acme", acme.GetProperty("values")[0].GetString());
        Assert.Equal(2, acme.GetProperty("records").GetInt64());
        Assert.Equal(30, acme.GetProperty("measure").GetProperty("max").GetDouble());
        Assert.Equal(20, acme.GetProperty("measure").GetProperty("avg").GetDouble());
        Assert.Equal("max", groups.GetProperty("stage").GetProperty("measure").GetProperty("kind").GetString());
        Assert.Contains(
            groups.GetProperty("buckets").EnumerateArray(),
            bucket => bucket.GetProperty("measures")[0].ValueKind == JsonValueKind.Number);
    }

    [Fact]
    public async Task GetGroups_ByAPropertyNotCountedOverTwoDays_IsRefusedAndCountsAsAUse()
    {
        var uses = new RecordedUses();
        await using var factory = await VeyraApiFactory.CreateAsync(
            postgres,
            services => services.AddSingleton<ILogPropertyUses>(uses));
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow;

        using var response = await admin.GetAsync(Url("| count by Tenant", now.AddDays(-2), now));
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();

        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        Assert.Contains(
            "An Admin can pin Tenant on Settings → Logs, so Veyra counts it over any range from then on.",
            problem.GetProperty("hints").EnumerateArray().Select(hint => hint.GetString()));
        Assert.Equal(86_400, problem.GetProperty("rangeSeconds").GetInt64());
        var recorded = Assert.Single(uses.Recorded);
        Assert.Equal([new LogPropertyUse("Tenant", LogPropertyKind.Text)], LogQueryUses.Of(recorded.Condition));
        Assert.True(recorded.Refused);
    }

    [Fact]
    public async Task GetGroups_ReadingMoreLinesThanTheBudget_IsRefusedWithHints()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(
            postgres,
            ("Veyra:Query:MaxCheckedRecords", "1000"));
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow;
        await WriteAsync(
            factory,
            [.. Enumerable.Range(0, 1_500).Select(index => Record(now.AddSeconds(-1 - index), ("Tenant", "acme")))]);

        using var response = await admin.GetAsync(Url("| count by Tenant", now.AddHours(-1), now));
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();

        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        Assert.Equal(1_500, problem.GetProperty("checkedRecords").GetInt64());
        Assert.Contains(
            "An Admin can pin Tenant on Settings → Logs, so Veyra counts it without reading the lines.",
            problem.GetProperty("hints").EnumerateArray().Select(hint => hint.GetString()));
    }

    [Fact]
    public async Task GetGroups_QueryWithoutAStage_IsABadRequest()
    {
        await using var factory = await VeyraApiFactory.CreateAsync(postgres);
        using var admin = await factory.CreateAdminClientAsync();
        var now = DateTimeOffset.UtcNow;

        using var response = await admin.GetAsync(Url("service:payments", now.AddHours(-1), now));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(16, (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("position").GetInt32());
    }

    private static async Task<JsonElement> GetAsync(
        HttpClient client,
        string q,
        DateTimeOffset from,
        DateTimeOffset to)
    {
        using var response = await client.GetAsync(Url(q, from, to));
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    private static Uri Url(string q, DateTimeOffset from, DateTimeOffset to) =>
        new(
            $"/api/v1/logs/groups?q={Uri.EscapeDataString(q)}&from={Uri.EscapeDataString(from.ToString("O"))}"
            + $"&to={Uri.EscapeDataString(to.ToString("O"))}",
            UriKind.Relative);

    private static Task WriteAsync(VeyraApiFactory factory, params LogRecord[] records) =>
        factory.Services.GetRequiredService<ILogWriter>().WriteAsync(records, CancellationToken.None);

    private static LogRecord Record(DateTimeOffset timestamp, params (string Key, string Value)[] attributes) => new(
        timestamp,
        timestamp,
        LogSeverity.Information,
        "Information",
        "work done",
        "payments",
        "production",
        null,
        null,
        attributes.ToDictionary(attribute => attribute.Key, attribute => attribute.Value),
        new Dictionary<string, string>());

    private sealed class RecordedUses : ILogPropertyUses
    {
        public ConcurrentQueue<(LogQueryNode Condition, long CheckedRecords, bool Refused)> Recorded { get; } = new();

        public void Record(LogQueryNode condition, long checkedRecords, bool refused) =>
            Recorded.Enqueue((condition, checkedRecords, refused));
    }
}
